// POST /api/change-phone  { phone, target? }
//
// 마이페이지 "휴대폰 번호를 변경해요" 플로우(Figma 3973:15330, 그다음 16090, 그다음 16297, 그다음 16478)
// 마지막 단계, 인증번호 검증까지 끝난 번호를 실제로 profiles.phone 에 반영한다.
//
// target(선택, 기본 'self', 2026-09-03)
//   'guardian'이면 본인 번호가 아니라 profiles.guardian_phone(학부모 번호)을
//   바꾼다, purpose 'guardian_change'로 인증된 건만 받는다. 'self'(기본)는
//   기존 동작 그대로 profiles.phone을 purpose 'phone_change'로 바꾼다.
//
// 왜 서버 API 인가
//   phone_verifications 는 RLS 전면 거부 + 권한 회수 테이블이다(sql/40_auth_signup.sql
//   [6] 주석, "이 파일과 라우트만 service_role로 그 테이블에 접근한다"). 클라이언트가
//   supabase.from('profiles').update({ phone }) 을 직접 부르면 인증번호 확인 여부와
//   무관하게 통과된다(profiles RLS 는 본인 행 수정만 확인하지 인증 이력을 보지
//   않는다), 그래서 "검증된 번호로만 바뀐다"를 강제하려면 이 라우트가 필요하다.
//   ChangeEmailModal 은 Supabase Auth 의 verifyOtp 가 이 검증을 대신 해주지만,
//   휴대폰은 profiles 의 커스텀 컬럼이라 대응하는 Auth 내장 플로우가 없다.
//
// 신뢰 경계
//   본인 확인은 세션 토큰(Authorization) 하나다, 현재 비밀번호 재확인은
//   ChangePhoneModal.jsx 가 이미 signInWithPassword 로 먼저 해 둔 뒤에만 이
//   엔드포인트를 부른다(자리를 비운 사이 남이 번호를 바꾸는 것을 막는 목적,
//   ChangePasswordModal.jsx 와 동일 근거).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import {
  CHANGE_PHONE_ERROR,
  changePhoneBody,
  type changePhoneResponseSchema,
} from "../../../shared/account/change-phone.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { nodeHeaders } from "../../_lib/hono/request.js";
import { validate } from "../../_lib/hono/validate.js";
import { isValidMobile, normalizePhone } from "../../_lib/phoneCode.js";
import { getBearerToken } from "../../_lib/serviceAccess.js";
import { isSchoolmentorSite } from "../../_lib/site.js";

/** 010-1234-5678 형태로 되돌린다. profiles.phone 은 입력 원문 표기가 섞여 있어 두 표기를 모두 대조한다. */
function toHyphenated(digits: string) {
  if (digits.length === 11)
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (digits.length === 10)
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return digits;
}

/**
 * 이 번호를 쓰는 가입 완료 계정의 id 를 읽는다.
 * 번호 유일 인덱스가 기관별로 바뀌어 DB 는 전역 중복을 더 막지 않는다. 직접 본다:
 * 스쿨멘토는 같은 기관 안(소속 없음은 소속 없는 계정끼리, 인덱스와 같은 기준), 위닝은 전체.
 */
async function findPhoneOwnerIds(
  supabase: SupabaseClient,
  userId: string,
  normalized: string,
): Promise<string[]> {
  let owners = supabase
    .from("profiles")
    .select("id")
    .not("member_type", "is", null)
    .or(`phone.eq.${normalized},phone.eq.${toHyphenated(normalized)}`);

  if (isSchoolmentorSite()) {
    const { data: me, error: meError } = await supabase
      .from("profiles")
      .select("tenant_id")
      .eq("id", userId)
      .maybeSingle();
    if (meError) throw meError;
    owners = me?.tenant_id
      ? owners.eq("tenant_id", me.tenant_id)
      : owners.is("tenant_id", null);
  }

  const { data, error } = await owners;
  if (error) throw error;
  return (data ?? []).map((row) => row.id);
}

const guard = publicRoute({
  unhandledMessage: "번호 변경 중 오류가 발생했습니다.",
  logLabel: "change-phone",
});

export const changePhone = publicFactory
  .createApp()
  .post("/", guard, validate("json", changePhoneBody), async (c) => {
    const body = c.req.valid("json");
    const rawPhone = body.phone.trim();
    const normalized = normalizePhone(rawPhone);
    const target = body.target ?? "self";

    if (!isValidMobile(normalized)) {
      throw new ProblemError(
        400,
        "휴대폰 번호 형식이 올바르지 않습니다.",
        CHANGE_PHONE_ERROR.INVALID_PHONE,
      );
    }

    // 이 라우트는 개별 401 사유마다 문구가 다르다("로그인이 필요합니다." 와
    // "로그인이 만료되었습니다..."). user() 미들웨어는 두 경우를 한 문구로 통일하므로,
    // 입력 검사가 인증보다 먼저인 순서와 문구를 지키려고 토큰을 여기서 직접 읽는다.
    const token = getBearerToken({ headers: nodeHeaders(c) });
    if (!token) {
      throw new ProblemError(
        401,
        "로그인이 필요합니다.",
        CHANGE_PHONE_ERROR.NOT_AUTHENTICATED,
      );
    }

    try {
      const supabaseAdmin = c.var.supabaseAdmin();

      const { data: userData, error: userError } =
        await supabaseAdmin.auth.getUser(token);
      const userId = userData?.user?.id ?? null;
      if (userError || !userId) {
        throw new ProblemError(
          401,
          "로그인이 만료되었습니다. 다시 로그인해 주세요.",
          CHANGE_PHONE_ERROR.NOT_AUTHENTICATED,
        );
      }

      // 이 번호로 verify-phone-code 를 통과한 가장 최근 미소비 발송 건을 찾는다.
      // send-phone-code 와 같은 정규화(digits-only)로 저장돼 있다.
      // target에 따라 요구하는 purpose가 다르다. self는 'phone_change'(기존
      // 동작), guardian은 'guardian_change'다. 서로 다른 purpose로 인증된
      // 건을 상대 target에 쓸 수 있게 하면, 본인 번호 인증만으로 학부모
      // 번호까지 바꿀 수 있게 되어 원치 않는 번호로 학부모 번호가 바뀐다.
      const purpose =
        target === "guardian" ? "guardian_change" : "phone_change";
      // 인증 이력 읽기와 번호 소유자 읽기는 사용자와 번호로 정해져 함께 시작한다.
      // 결과는 원래 순서(인증 500/400, 번호 409)대로 본다.
      const verificationRead = startEarly(
        supabaseAdmin
          .from("phone_verifications")
          .select("id, expires_at")
          .eq("phone", normalized)
          .eq("purpose", purpose)
          .not("verified_at", "is", null)
          .is("consumed_at", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      );
      const ownersRead =
        target === "self"
          ? startEarly(findPhoneOwnerIds(supabaseAdmin, userId, normalized))
          : null;

      const { data: verification, error: verificationError } =
        await verificationRead;

      if (verificationError) {
        console.error("[change-phone] 인증 이력 조회 실패:", verificationError);
        throw new ProblemError(
          500,
          "처리 중 오류가 발생했습니다.",
          CHANGE_PHONE_ERROR.UNKNOWN,
        );
      }

      if (
        !verification ||
        new Date(verification.expires_at).getTime() < Date.now()
      ) {
        throw new ProblemError(
          400,
          "인증번호 확인을 먼저 완료해 주세요.",
          CHANGE_PHONE_ERROR.NOT_VERIFIED,
        );
      }

      // 본인 번호만 중복을 본다. 학부모 번호는 대상이 아니다.
      if (ownersRead) {
        const ownerIds = await ownersRead;
        if (ownerIds.some((id) => id !== userId)) {
          throw new ProblemError(
            409,
            "이미 사용 중인 휴대폰 번호입니다.",
            CHANGE_PHONE_ERROR.PHONE_TAKEN,
          );
        }
      }

      // 소비를 번호 변경보다 먼저 한다. 아직 소비되지 않은 건만 고치는 조건부 갱신이 동시 요청 중 하나만 통과시키는 자리라,
      // 여기서 이긴 요청만 번호를 바꾼다. 번호를 먼저 바꾸면 진 요청도 이미 번호를 바꾼 뒤라 되돌릴 수 없다.
      // 소비 뒤 번호 변경이 실패하면 인증을 다시 받아야 하지만, 같은 인증이 두 번 쓰이는 것보다 안전하다.
      const { data: consumed, error: consumeError } = await supabaseAdmin
        .from("phone_verifications")
        .update({ consumed_at: new Date().toISOString() })
        .eq("id", verification.id)
        .is("consumed_at", null)
        .select("id");

      if (consumeError) {
        console.error(
          "[change-phone] phone_verifications 소비 마킹 실패:",
          consumeError,
        );
        throw new ProblemError(
          500,
          "처리 중 오류가 발생했습니다.",
          CHANGE_PHONE_ERROR.UNKNOWN,
        );
      }

      // 다른 요청이 먼저 소비했다. 쓰였거나 만료된 인증과 같은 응답을 준다.
      if (consumed?.length !== 1) {
        throw new ProblemError(
          400,
          "인증번호 확인을 먼저 완료해 주세요.",
          CHANGE_PHONE_ERROR.NOT_VERIFIED,
        );
      }

      // profiles.phone(또는 guardian_phone) 은 기존 인라인 편집(ProfileTab)과
      // 같은 표기(사용자 입력 원문)를 그대로 저장한다. 정규화된 digits-only 로
      // 바꾸면 기존 표시 형식(010-1234-5678)과 갈린다.
      const updateColumn = target === "guardian" ? "guardian_phone" : "phone";
      const { error: updateError } = await supabaseAdmin
        .from("profiles")
        .update({
          [updateColumn]: rawPhone,
          updated_at: new Date().toISOString(),
        })
        .eq("id", userId);

      if (updateError) {
        console.error(
          `[change-phone] profiles.${updateColumn} 갱신 실패:`,
          updateError,
        );
        throw new ProblemError(
          500,
          "번호 변경에 실패했습니다.",
          CHANGE_PHONE_ERROR.UNKNOWN,
        );
      }

      return c.json({
        phone: rawPhone,
        target,
      } satisfies z.output<typeof changePhoneResponseSchema>);
    } catch (error) {
      if (error instanceof ProblemError) throw error;
      console.error("[change-phone] 오류:", error);
      throw new ProblemError(
        500,
        "번호 변경 중 오류가 발생했습니다.",
        CHANGE_PHONE_ERROR.UNKNOWN,
      );
    }
  })
  .all("/", methodNotAllowed("POST"));
