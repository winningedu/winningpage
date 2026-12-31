// GET, PATCH /api/mypage/profile
// Authorization: Bearer <access_token>
//
// 마이페이지 "내 정보" 화면의 본인 프로필 읽기와 일부 칸 저장. 계약은 packages/shared/mypage/profile.ts 다.
// 예전 브라우저 코드(supabase.from("profiles") select, upsert)를 서버로 옮겼고, 저장은 이미 있는 본인 행의 update 다.
//   - 호출자 토큰의 클라이언트(createSupabaseUserClient)로 불러 profiles RLS(profiles_select_own, profiles_update_own)와
//     이름, 소속 잠금 트리거가 그대로 판정한다. 대상 행은 늘 토큰의 사용자이고 본문으로 id 를 받지 않는다.
//   - 브라우저 롤은 profiles INSERT 권한이 없다. 행은 가입 함수가 만든다.
//
//   GET   200 본인 행(화면용 칸만)   404 NOT_FOUND   500
//   PATCH 200 저장한 칸              400 VALIDATION_FAILED(허용 밖 칸, 빈 본문, 올바르지 않은 시간대, 오늘 이후의 생년월일)
//                                    404 NOT_FOUND(본인 행이 없다)
//                                    403 NOT_STUDENT(생년월일은 학생만)   409 BIRTH_DATE_LOCKED(이미 값이 있음)
//                                    400 BIRTH_DATE_NOT_UNDER14(법정대리인 본인확인으로 가입한 학생에게 맞지 않는 날짜)   500
// 생년월일은 학생이 비어 있을 때 한 번만 넣는다. 저장 전에 본인 행(member_type, birth_date, time_zone)을 읽어 가리고,
// "과거인가" 는 그 행에 저장된 시간대의 오늘로 비교한다. 읽고 쓰는 사이에 다른 요청이 먼저 넣는 경쟁은
// 트리거 fn_profiles_lock_identity_fields 가 마지막으로 막는다(이미 값이 있는 경쟁은 500, 학생만, 오늘 이전, 법정대리인 본인확인 규칙은 WC160, WC159, WC161 을 위 코드로 옮긴다).

import { ymdIn } from "@winning/core/time/day.js";
import { isValidTimeZone } from "@winning/core/time/zone.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  type myProfileResponse,
  PROFILE_CODE,
  updateProfileBody,
  type updateProfileResponse,
} from "@winning/shared/mypage/profile.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "프로필을 처리하지 못했습니다.",
  logLabel: "mypage/profile",
  headers: { "Cache-Control": "no-store" },
});

const PROFILE_COLUMNS =
  "id, name, email, username, phone, guardian_phone, region, school_type, school_name, member_type, role, birth_date, gender, time_zone, marketing_agreed, ads_agreed";

const BIRTH_DATE_PROBLEMS: Record<string, ProblemError> = {
  WC160: new ProblemError(
    403,
    "생년월일은 학생 계정만 입력할 수 있습니다.",
    PROFILE_CODE.NOT_STUDENT,
  ),
  WC159: new ProblemError(
    400,
    "생년월일은 오늘보다 앞선 날짜여야 합니다.",
    PROBLEM_CODE.VALIDATION_FAILED,
  ),
  WC161: new ProblemError(
    400,
    "법정대리인 본인확인으로 가입한 학생은 만 14세 미만이 되는 생년월일만 입력할 수 있습니다.",
    PROFILE_CODE.BIRTH_DATE_NOT_UNDER14,
  ),
};

const birthDateProblem = (code: string | undefined) =>
  code === undefined ? undefined : BIRTH_DATE_PROBLEMS[code];

export const profile = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const { data, error } = await createSupabaseUserClient(c.var.token)
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", c.var.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound("프로필");
    return c.json(data satisfies z.output<typeof myProfileResponse>);
  })
  .patch("/", guard, validate("json", updateProfileBody), async (c) => {
    const body = c.req.valid("json");
    if (body.time_zone !== undefined && !isValidTimeZone(body.time_zone)) {
      throw new ProblemError(
        400,
        "시간대를 다시 선택해 주세요.",
        PROBLEM_CODE.VALIDATION_FAILED,
      );
    }
    const client = createSupabaseUserClient(c.var.token);
    if (body.birth_date !== undefined) {
      const { data: current, error: readError } = await client
        .from("profiles")
        .select("member_type, birth_date, time_zone")
        .eq("id", c.var.user.id)
        .maybeSingle();
      if (readError) throw readError;
      if (current?.member_type !== "student") {
        throw new ProblemError(
          403,
          "생년월일은 학생 계정만 입력할 수 있습니다.",
          PROFILE_CODE.NOT_STUDENT,
        );
      }
      if (current.birth_date !== null) {
        throw new ProblemError(
          409,
          "생년월일은 한 번 입력하면 바꿀 수 없습니다.",
          PROFILE_CODE.BIRTH_DATE_LOCKED,
        );
      }
      if (body.birth_date >= ymdIn(new Date(), current.time_zone)) {
        throw new ProblemError(
          400,
          "생년월일은 오늘보다 앞선 날짜여야 합니다.",
          PROBLEM_CODE.VALIDATION_FAILED,
        );
      }
    }
    const { data: saved, error } = await client
      .from("profiles")
      .update({
        updated_at: new Date().toISOString(),
        // 빠진 칸은 키를 빼서 그 칸을 건드리지 않는다.
        ...(body.school_type !== undefined && {
          school_type: body.school_type,
        }),
        ...(body.school_name !== undefined && {
          school_name: body.school_name,
        }),
        ...(body.time_zone !== undefined && { time_zone: body.time_zone }),
        ...(body.marketing_agreed !== undefined && {
          marketing_agreed: body.marketing_agreed,
        }),
        ...(body.ads_agreed !== undefined && { ads_agreed: body.ads_agreed }),
        ...(body.birth_date !== undefined && {
          birth_date: body.birth_date,
        }),
      })
      .eq("id", c.var.user.id)
      .select("id");
    // DB 트리거(fn_profiles_lock_identity_fields)가 생년월일 첫 입력 규칙을 마지막으로 지킨다. 라우트 검사를 거치지 않은 경쟁에도 같은 거절을 준다.
    if (error) throw birthDateProblem(error.code) ?? error;
    if (!saved?.length) throw notFound("프로필");
    return c.json(body satisfies z.output<typeof updateProfileResponse>);
  })
  .all("/", methodNotAllowed("GET", "PATCH"));
