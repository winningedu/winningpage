// GET, PATCH /api/mypage/profile
// Authorization: Bearer <access_token>
//
// 마이페이지 "내 정보" 화면의 본인 프로필 읽기와 일부 칸 저장. 계약은 shared/mypage/profile.ts 다.
// 예전 브라우저 코드(supabase.from("profiles") select, upsert)와 같은 범위를 서버로 옮겼다.
//   - 호출자 토큰의 클라이언트(createSupabaseUserClient)로 불러 profiles RLS(profiles_select_own, profiles_update_own,
//     profiles_insert_own)와 이름, 소속 잠금 트리거가 그대로 판정한다. 대상 행은 늘 토큰의 사용자이고 본문으로 id 를 받지 않는다.
//
//   GET   200 본인 행(화면용 칸만)   404 NOT_FOUND   500
//   PATCH 200 저장한 칸              400 VALIDATION_FAILED(허용 밖 칸, 빈 본문, 올바르지 않은 시간대, 오늘 이후의 생년월일)
//                                    403 NOT_STUDENT(생년월일은 학생만)   409 BIRTH_DATE_LOCKED(이미 값이 있음)   500
// 생년월일은 학생이 비어 있을 때 한 번만 넣는다. 저장 전에 본인 행(member_type, birth_date, time_zone)을 읽어 가리고,
// "과거인가" 는 그 행에 저장된 시간대의 오늘로 비교한다. 읽고 쓰는 사이에 다른 요청이 먼저 넣는 경쟁은
// 트리거 fn_profiles_lock_identity_fields 가 마지막으로 막는다(그 드문 경우는 500).

import type { z } from "zod";
import { PROBLEM_CODE } from "../../../shared/http/codes.js";
import {
  type myProfileResponse,
  PROFILE_CODE,
  updateProfileBody,
  type updateProfileResponse,
} from "../../../shared/mypage/profile.js";
import { ymdIn } from "../../../src/lib/time/day.js";
import { isValidTimeZone } from "../../../src/lib/time/zone.js";
import { userFactory } from "../../_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFound,
  ProblemError,
} from "../../_lib/hono/problem.js";
import { user } from "../../_lib/hono/user.js";
import { validate } from "../../_lib/hono/validate.js";
import { createSupabaseUserClient } from "../../_lib/supabaseUser.js";

const guard = user({
  unhandledMessage: "프로필을 처리하지 못했습니다.",
  logLabel: "mypage/profile",
  headers: { "Cache-Control": "no-store" },
});

const PROFILE_COLUMNS =
  "id, name, email, phone, guardian_phone, region, school_type, school_name, member_type, role, birth_date, gender, time_zone, marketing_agreed, ads_agreed";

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
    const { error } = await client.from("profiles").upsert(
      {
        id: c.var.user.id,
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
      },
      { onConflict: "id" },
    );
    if (error) throw error;
    return c.json(body satisfies z.output<typeof updateProfileResponse>);
  })
  .all("/", methodNotAllowed("GET", "PATCH"));
