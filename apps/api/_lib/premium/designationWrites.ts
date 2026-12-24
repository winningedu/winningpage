// 지정, 수정, 해제. 검증과 감사 로그는 DB 함수가 맡고 여기서는 인자와 오류만 잇는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  DesignationCreated,
  DesignationReleased,
  DesignationUpdated,
  designationCreateSchema,
  designationUpdateSchema,
} from "@winning/shared/premium/designation.js";
import type { z } from "zod";
import { retryOnDeadlock } from "#api/_lib/db/retryOnDeadlock.js";
import {
  designationProblem,
  restoreReason,
} from "#api/_lib/premium/designationErrors.js";

/** 감사 로그에 남길 작업자. */
export interface Actor {
  userId: string;
  ip: string | null;
}

export async function designate(
  db: SupabaseClient,
  actor: Actor,
  input: z.output<typeof designationCreateSchema>,
): Promise<DesignationCreated> {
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
  return { id: data };
}

export async function updateDesignation(
  db: SupabaseClient,
  actor: Actor,
  id: string,
  input: z.output<typeof designationUpdateSchema>,
): Promise<DesignationUpdated> {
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
