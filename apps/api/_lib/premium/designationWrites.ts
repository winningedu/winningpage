// 지정, 수정, 해제. 검증과 감사 로그는 DB 함수가 맡고 여기서는 인자와 오류만 잇는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { ymdIn } from "@winning/core/time/day.js";
import { isValidTimeZone } from "@winning/core/time/zone.js";
import {
  type DesignationCreated,
  type DesignationReleased,
  type DesignationUpdated,
  type designationCreateSchema,
  type designationUpdateSchema,
  PREMIUM_DESIGNATION_CODE,
} from "@winning/shared/premium/designation.js";
import type { z } from "zod";
import { scheduleAfterResponse } from "#api/_lib/afterResponse.js";
import { retryOnDeadlock } from "#api/_lib/db/retryOnDeadlock.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import {
  designationProblem,
  restoreReason,
} from "#api/_lib/premium/designationErrors.js";
import { sendDesignationNotifications } from "#api/_lib/premium/notify.js";
import type { Actor } from "#api/_lib/premium/types.js";

/** 회원 계정이 없는 uwellnow 직원. 스크립트만 쓰고 DB 가 'uwellnow' 로 남긴다. */
interface UwellnowActor {
  userId: null;
  ip: null;
}

// "오늘"은 지정에 적은 시간대의 날짜다. 모르는 시간대는 DB 함수가 거절한다.
function assertBirthDate({
  birthDate,
  timeZone,
  under14Consent,
}: {
  birthDate: string | null;
  timeZone: string;
  under14Consent: boolean;
}) {
  if (!birthDate || !isValidTimeZone(timeZone)) return;
  const today = ymdIn(new Date(), timeZone);
  if (birthDate > today) {
    throw invalidInput("생년월일은 오늘보다 뒤일 수 없습니다.");
  }
  // 14번째 생일부터 14세다. 02-29 생의 평년 생일은 문자열 비교로 03-01 이 된다.
  const fourteenth = `${Number(birthDate.slice(0, 4)) + 14}${birthDate.slice(4)}`;
  if (today < fourteenth && !under14Consent) {
    throw invalidInput(
      "14세 미만 학생은 보호자의 서면 동의를 확인해야 지정할 수 있습니다.",
    );
  }
}

const invalidInput = (detail: string) =>
  new ProblemError(400, detail, PREMIUM_DESIGNATION_CODE.INVALID_INPUT);

export async function designate(
  db: SupabaseClient,
  actor: Actor | UwellnowActor,
  input: z.output<typeof designationCreateSchema>,
): Promise<DesignationCreated> {
  assertBirthDate(input);
  const { data, error } = await db.rpc("fn_premium_designate", {
    p_actor: actor.userId,
    p_ip: actor.ip,
    p_student: input.studentId,
    p_tenant: input.tenantId,
    p_class: input.classId,
    p_grade: input.grade,
    p_start: input.startDate,
    p_end: input.endDate,
    p_time_zone: input.timeZone,
    p_phone: input.phone,
    p_birth_date: input.birthDate,
    p_contract_parent: input.contractParentId,
    p_under14_consent: input.under14Consent,
    p_parent_share_consent: input.parentShareConsent,
  });
  if (error) throw designationProblem(error);
  scheduleAfterResponse(() => sendDesignationNotifications(db, data));
  return { id: data };
}

export async function updateDesignation(
  db: SupabaseClient,
  actor: Actor | UwellnowActor,
  id: string,
  input: z.output<typeof designationUpdateSchema>,
): Promise<DesignationUpdated> {
  assertBirthDate(input);
  const { data, error } = await db.rpc("fn_premium_update", {
    p_actor: actor.userId,
    p_ip: actor.ip,
    p_designation: id,
    p_version: input.version,
    p_start: input.startDate,
    p_end: input.endDate,
    p_time_zone: input.timeZone,
    p_phone: input.phone,
    p_birth_date: input.birthDate,
    p_contract_parent: input.contractParentId,
    p_under14_consent: input.under14Consent,
    p_parent_share_consent: input.parentShareConsent,
  });
  if (error) throw designationProblem(error);
  return { version: data };
}

export async function releaseDesignation(
  db: SupabaseClient,
  actor: Actor,
  id: string,
  version: number,
): Promise<DesignationReleased> {
  const { data, error } = await retryOnDeadlock(() =>
    db.rpc("fn_premium_release", {
      p_actor: actor.userId,
      p_ip: actor.ip,
      p_designation: id,
      p_version: version,
    }),
  );
  if (error) throw designationProblem(error);
  const [result] = data as {
    restore_error: string | null;
    class_needed: boolean;
  }[];
  if (!result) throw new Error("premium release returned no row");
  return {
    restoreError: result.restore_error,
    restoreReason: restoreReason(result.restore_error),
    classNeeded: result.class_needed,
  };
}
