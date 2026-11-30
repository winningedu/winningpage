// POST /api/send-phone-code  { phone, purpose?, tenant_code?, catch_all? }
// 요청, 응답 계약은 shared/account/send-phone-code.ts 다. 오류는 problem 이고 code 가 옛 reason 값이다.
//
// 휴대폰 인증번호를 발송하고 해시만 DB에 남긴다. 평문 코드는 어디에도 저장하지
// 않으며 응답에도 포함하지 않는다.
//
// 인증이 필요 없는(로그인 전) 엔드포인트다. 학부모 가입은 계정을 만들기 전에
// 휴대폰 인증을 하기 때문이다. 대신 실제 요금이 나가는 API이므로 한도를
// 4겹으로 건다 — 번호별 쿨타임/시간당/일일, IP별, 전역 일일 상한.
// (api/_lib/phoneCode.js checkSendLimits)
//
// 인증 성공 사실은 가입 RPC가 다시 확인한다(sql/40_auth_signup.sql [14]/[15] —
// phone_verifications.verified_at 조회 후 consumed_at으로 소비). 그래서 이 단계를
// 건너뛰고 가입을 완료할 수는 없다.
//
// 가입 목적 발송은 이미 가입에 쓰인 번호를 먼저 걸러낸다(code phone_taken).
// 최종 판정은 아니다 — 동시 가입 경합은 profiles의 unique 인덱스와 가입 RPC의
// duplicate_phone이 잡는다.
//
// 스쿨멘토 가입(2026-11-06)은 번호 유일성이 기관 안에서만이다(profiles_tenant_phone_
// unique_idx). 스쿨멘토에서 purpose 'signup'에 tenant_code(소속코드) 또는 catch_all:true(기타 소속)를
// 같이 보내면 그 기관 안에서만 중복을 본다. 위닝은 보내도 무시하고 전체에서 본다.
// 기관 id는 클라이언트에서 받지 않는다 — 코드를 서버가 fn_signup_tenant_lookup으로 푼다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import {
  SEND_PHONE_CODE_ERROR,
  sendPhoneCodeBody,
  sendPhoneCodePurposeSchema,
  type sendPhoneCodeResponseSchema,
} from "../../../shared/account/send-phone-code.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { nodeHeaders } from "../../_lib/hono/request.js";
import { validate } from "../../_lib/hono/validate.js";
import {
  getChannel,
  isDryRun,
  sendVerificationCode,
} from "../../_lib/messaging/aligo.js";
import {
  CODE_TTL_SECONDS,
  COOLDOWN_SECONDS,
  checkSendLimits,
  generateCode,
  getClientIp,
  hashCode,
  isValidMobile,
  maskPhone,
  normalizePhone,
} from "../../_lib/phoneCode.js";
import { lookupSignupTenant } from "../../_lib/signup/tenant.js";
import { isSchoolmentorSite } from "../../_lib/site.js";

type TenantScope =
  | { kind: "global" }
  | { kind: "tenant"; tenantId: string }
  | { kind: "unknown" }
  | { kind: "attempts_exceeded" };

// 가입 목적의 발송만 중복 번호를 막는다. 'phone_change'는 로그인한 본인의 번호가
// 자기 자신과 중복으로 잡히는데, 이 엔드포인트는 인증이 없어서 본인을 구분할 수 없다.
// 'mentor_apply'(멘토 지원서 본인인증)도 여기 넣으면 안 된다 — 지원은 비회원 기준이지만
// 이미 위닝에듀 회원인 대학생이 지원하는 경우가 정상 시나리오이고, 넣는 순간 그 번호가
// isPhoneTaken에 걸려 409 'phone_taken'으로 거절돼 지원 자체가 막힌다.
const SIGNUP_PURPOSES = ["signup", "parent_signup"];

/**
 * 010-1234-5678 형태로 되돌린다.
 *
 * profiles.phone은 입력값을 그대로 저장해서(complete_signup_profile) 하이픈이 섞인
 * 행이 있다. 조회는 숫자만으로 하고 싶지만 PostgREST에서 정규화 함수를 쓸 수 없어
 * 두 표기를 모두 대조한다.
 */
function toHyphenated(digits: string) {
  if (digits.length === 11)
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (digits.length === 10)
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return digits;
}

/**
 * 이미 가입이 끝난 계정이 쓰고 있는 번호인지 본다.
 *
 * member_type이 채워진 행만 센다. 이메일 인증만 하고 이탈한 계정은 트리거가
 * profiles 행을 미리 만들어두지만 아직 번호가 없고, 있더라도 가입이 끝난 게
 * 아니다(sql/40_auth_signup.sql [9]와 같은 판정 기준).
 */
async function isPhoneTaken(
  supabase: SupabaseClient,
  phone: string,
  tenantId?: string,
) {
  let query = supabase
    .from("profiles")
    .select("id")
    .not("member_type", "is", null)
    .or(`phone.eq.${phone},phone.eq.${toHyphenated(phone)}`);

  if (tenantId) query = query.eq("tenant_id", tenantId);

  const { data, error } = await query.limit(1);

  // 조회가 실패했다고 발송까지 막으면 장애가 가입 전면 중단으로 번진다.
  // 최종 방어선은 DB의 unique 인덱스와 가입 RPC(duplicate_phone)다.
  if (error) {
    console.error("[send-phone-code] 번호 중복 조회 실패:", error);
    return false;
  }

  return Array.isArray(data) && data.length > 0;
}

/**
 * 가입 중복 검사 범위를 정한다. tenant_code는 fn_signup_tenant_lookup(IP당 실패 한도
 * 포함)으로, catch_all은 is_catch_all 기관으로 푼다. 둘 다 없으면 전체(위닝)다.
 */
async function resolveTenantScope(
  supabase: SupabaseClient,
  body: { tenant_code?: string | undefined; catch_all?: boolean | undefined },
  ip: string,
): Promise<TenantScope> {
  // 기관별 범위는 스쿨멘토만 쓴다. 위닝은 보내도 무시하고 전체에서 본다.
  if (!isSchoolmentorSite()) return { kind: "global" };

  if (body.catch_all === true) {
    const { data, error } = await supabase
      .from("tenants")
      .select("id")
      .eq("is_catch_all", true)
      .maybeSingle();

    if (error) throw error;
    return data?.id
      ? { kind: "tenant", tenantId: data.id }
      : { kind: "unknown" };
  }

  if (body.tenant_code !== undefined) {
    const found = await lookupSignupTenant(supabase, body.tenant_code, ip);
    if (found.ok) return { kind: "tenant", tenantId: found.tenant.id };
    return found.reason === "rate_limited"
      ? { kind: "attempts_exceeded" }
      : { kind: "unknown" };
  }

  return { kind: "global" };
}

const IP_HOURLY_MESSAGE = "요청이 많습니다. 잠시 후 다시 시도해 주세요.";

const LIMIT_MESSAGES: Record<string, string> = {
  cooldown: "잠시 후에 다시 시도해 주세요.",
  hourly_limit: "인증번호 요청이 많습니다. 1시간 후에 다시 시도해 주세요.",
  daily_limit: "오늘 요청 가능한 횟수를 초과했습니다. 내일 다시 시도해 주세요.",
  ip_hourly_limit: IP_HOURLY_MESSAGE,
  ip_daily_limit: "요청이 많습니다. 내일 다시 시도해 주세요.",
  service_daily_limit:
    "일시적으로 인증번호 발송이 어렵습니다. 고객센터로 문의해 주세요.",
};

const guard = publicRoute({
  unhandledMessage: "인증번호 발송 중 오류가 발생했습니다.",
  logLabel: "send-phone-code",
});

export const sendPhoneCode = publicFactory
  .createApp()
  .post("/", guard, validate("json", sendPhoneCodeBody), async (c) => {
    const body = c.req.valid("json");
    const phone = normalizePhone(body.phone);
    const parsedPurpose = sendPhoneCodePurposeSchema.safeParse(body.purpose);
    const purpose = parsedPurpose.success ? parsedPurpose.data : "signup";

    if (!isValidMobile(phone)) {
      throw new ProblemError(
        400,
        "휴대폰 번호 형식이 올바르지 않습니다.",
        SEND_PHONE_CODE_ERROR.INVALID_PHONE,
      );
    }

    const ip = getClientIp({ headers: nodeHeaders(c) });

    if (!ip) {
      throw new ProblemError(
        400,
        "요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
        SEND_PHONE_CODE_ERROR.CLIENT_IP_MISSING,
      );
    }

    try {
      const supabase = c.var.supabaseAdmin();

      // 한도 읽기는 번호와 IP 만 필요하다. 소속 확인, 번호 중복 조회와 함께 시작하고 결과는 원래 순서(소속, 번호, 한도)대로 본다.
      const limitRead = startEarly(checkSendLimits(supabase, { phone, ip }));

      // 한도 검사보다 먼저 본다. 어차피 가입할 수 없는 번호에 문자 요금과
      // 쿨타임을 쓸 이유가 없다.
      const scope: TenantScope =
        purpose === "signup"
          ? await resolveTenantScope(supabase, body, ip)
          : { kind: "global" };

      if (scope.kind === "unknown") {
        throw new ProblemError(
          400,
          "소속코드를 다시 확인해 주세요.",
          SEND_PHONE_CODE_ERROR.TENANT_NOT_FOUND,
        );
      }

      if (scope.kind === "attempts_exceeded") {
        c.header("Retry-After", "3600");
        throw new ProblemError(
          429,
          IP_HOURLY_MESSAGE,
          SEND_PHONE_CODE_ERROR.TENANT_CODE_ATTEMPTS_EXCEEDED,
        );
      }

      if (
        SIGNUP_PURPOSES.includes(purpose) &&
        (await isPhoneTaken(
          supabase,
          phone,
          scope.kind === "tenant" ? scope.tenantId : undefined,
        ))
      ) {
        throw new ProblemError(
          409,
          "중복된 전화번호입니다.",
          SEND_PHONE_CODE_ERROR.PHONE_TAKEN,
        );
      }

      const limit = await limitRead;

      if (!limit.allowed) {
        // Retry-After는 초 단위 표준 헤더다. 프론트가 쿨타임 표시에 쓸 수 있다.
        const retryAfter = limit.retryAfter || COOLDOWN_SECONDS;
        c.header("Retry-After", String(retryAfter));
        throw new ProblemError(
          429,
          (limit.reason && LIMIT_MESSAGES[limit.reason]) ||
            "잠시 후에 다시 시도해 주세요.",
          limit.reason ?? SEND_PHONE_CODE_ERROR.UNKNOWN,
          { retry_after: retryAfter },
        );
      }

      const code = generateCode();
      const expiresAt = new Date(
        Date.now() + CODE_TTL_SECONDS * 1000,
      ).toISOString();

      // 발송을 먼저 시도한다. 저장부터 하면 발송이 실패했을 때 쿨타임만 소모된다.
      const result = await sendVerificationCode({ phone, code });

      if (!result.ok) {
        console.error(
          `[send-phone-code] 발송 실패 ${maskPhone(phone)} channel=${result.channel} ` +
            `code=${result.providerCode} message=${result.providerMessage}`,
        );

        throw new ProblemError(
          502,
          "인증번호 발송에 실패했습니다. 잠시 후 다시 시도해 주세요.",
          SEND_PHONE_CODE_ERROR.SEND_FAILED,
        );
      }

      const { error: insertError } = await supabase
        .from("phone_verifications")
        .insert({
          phone,
          code_hash: hashCode(phone, code),
          purpose,
          expires_at: expiresAt,
          request_ip: ip,
        });

      if (insertError) {
        // 문자는 이미 나갔는데 기록이 안 된 상태다. 사용자는 코드를 받았지만
        // 검증할 수 없으므로 재발송을 유도한다.
        console.error("[send-phone-code] 인증 기록 저장 실패:", insertError);

        throw new ProblemError(
          500,
          "인증번호 처리 중 문제가 발생했습니다. 다시 시도해 주세요.",
          SEND_PHONE_CODE_ERROR.STORE_FAILED,
        );
      }

      return c.json({
        expires_in: CODE_TTL_SECONDS,
        cooldown: COOLDOWN_SECONDS,
        // 운영에서는 항상 false여야 한다. true면 문자가 실제로 안 나간 것이다.
        dry_run: Boolean(result.dryRun),
        channel: getChannel(),
      } satisfies z.output<typeof sendPhoneCodeResponseSchema>);
    } catch (error) {
      if (error instanceof ProblemError) throw error;
      console.error("[send-phone-code] 오류:", error);

      // 설정 누락(프록시, 키, 시크릿)은 개발자가 봐야 할 오류라 구분해 남긴다.
      const isConfigError =
        /환경변수|FIXIE_URL|PHONE_CODE_SECRET/.test(
          error instanceof Error ? error.message : String(error),
        ) && !isDryRun();

      throw new ProblemError(
        500,
        "인증번호 발송 중 오류가 발생했습니다.",
        isConfigError
          ? SEND_PHONE_CODE_ERROR.SERVER_MISCONFIGURED
          : SEND_PHONE_CODE_ERROR.UNKNOWN,
      );
    }
  })
  .all("/", methodNotAllowed("POST"));
