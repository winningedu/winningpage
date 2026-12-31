// POST /api/find-account-by-phone  { phone }
//
// "아이디(이메일) 찾기", 휴대폰 인증을 마친 사용자에게 그 번호로 가입된 계정의
// 마스킹된 이메일을 보여준다. 원본 이메일은 응답 어디에도 담지 않는다.
//
// 조회 순서(2026-09-03), 학생이 본인 명의 휴대폰이 없어 학부모 번호를
// profiles.guardian_phone에 저장하는 경우를 지원한다. ① profiles.phone 매치를
// 먼저 본다(기존 동작), 있으면 그 결과만 쓴다. ② phone 매치가 하나도 없으면
// guardian_phone 매치 전부를 본다(그 번호를 학부모 번호로 등록한 학생 계정이
// 여러 명일 수 있다, 형제자매). 응답의 masked_email(첫 건, 하위호환)과
// masked_emails(전체 배열)는 항상 같은 소스(phone 우선, 없으면 guardian_phone)에서
// 나온다, 두 소스를 섞어 보여주면 "이 번호가 본인 번호로 가입돼 있다"는
// 정보와 "이 번호를 학부모 번호로 등록한 계정이 있다"는 정보가 응답 하나에
// 뒤섞여 오해를 준다.
//
// 발급 계정(이메일이 없거나 합성 주소)은 결과에 넣지 않는다. 이런 행을 먼저 뺀 뒤에 본인 번호와 학부모 번호를
// 고르므로, 학부모를 발급해도 그 번호로 가입한 기존 학생이 그대로 나온다.
//
// 인증 필수(로그인 아님, 휴대폰 인증)
//   프론트가 /api/send-phone-code(purpose:'find_account'), 그다음 /api/verify-phone-code로
//   이 번호가 본인 것임을 이미 증명한 뒤에만 이 라우트를 호출한다. 여기서는 그 인증이
//   실제로 남아 있는지(phone_verifications.verified_at) 서버가 다시 확인하고, 조회가
//   끝나면 consumed_at을 찍어 같은 인증으로 여러 번 조회하지 못하게 한다, 그렇지
//   않으면 재인증 없이 계정 조회를 무한 반복할 수 있다.
//
// accounts(2026-11-06, 스쿨멘토), 같은 번호로 소속이 다른 계정이 여러 개일 수 있어
// 가린 이메일과 소속 이름을 계정마다 같이 준다. 선생님만 이메일이 없는(합성 이메일)
// 로그인 아이디 계정이라 앞 3글자만 보이고 나머지 *인 아이디(결정 80)를 준다.
//
// 계정 존재 여부를 노출하지 않는 원칙과의 관계
//   다른 라우트들은 "이메일이 이미 가입돼 있다/없다"를 알려주지 않는다(계정 존재
//   추측 방지). 여기서는 그 원칙이 그대로 적용되지 않는다, 이 번호의 소유권을
//   OTP로 이미 증명한 뒤이기 때문이다. "이 번호로 가입한 계정이 없다"는 답은 그
//   번호를 실제로 가진 사람에게만 의미 있는 정보다.

import { startEarly } from "@winning/core/concurrency/startEarly.js";
import {
  FIND_ACCOUNT_ERROR,
  findAccountByPhoneBody,
  type findAccountByPhoneResponseSchema,
} from "@winning/shared/account/find-account-by-phone.js";
import { isSyntheticEmail } from "@winning/shared/auth/synthetic-email.js";
import type { z } from "zod";
import { toHyphenated } from "#api/_lib/account/toHyphenated.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { validate } from "#api/_lib/hono/validate.js";
import { isValidMobile, normalizePhone } from "#api/_lib/phoneCode.js";

type Response = z.output<typeof findAccountByPhoneResponseSchema>;
type FoundAccount = Extract<Response, { found: true }>["accounts"][number];

interface ProfileMatch {
  email: string | null;
  username: string | null;
  member_type: string | null;
  tenants: { name: string } | null;
}

// verify-phone-code가 verified_at을 찍은 뒤 이 창 안에서만 조회를 허용한다.
// 인증 화면과 결과 화면 사이의 자연스러운 지연은 허용하되, 인증을 무한정
// 들고 있다가 한참 뒤에 쓰는 것은 막는다.
const VERIFICATION_WINDOW_MS = 10 * 60 * 1000; // 10분

/** ab****@gm***.com 형태로 가린다. 원본 이메일은 이 함수를 거친 결과만 응답에 남는다. */
function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "****";

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const domainName = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";

  const maskedLocal =
    local.length <= 2 ? `${local.slice(0, 1)}*` : `${local.slice(0, 2)}****`;
  const maskedDomain =
    domainName.length <= 2
      ? `${domainName.slice(0, 1)}*`
      : `${domainName.slice(0, 2)}***`;

  return `${maskedLocal}@${maskedDomain}${tld}`;
}

/** 앞 3글자만 남기고 나머지를 *로 가린다(결정 80). */
function maskUsername(username: string): string {
  return username.slice(0, 3) + "*".repeat(Math.max(username.length - 3, 0));
}

/** 결과에 쓸 이메일. 선생님이 아닌 계정의 합성 주소(발급 계정)는 빈 값과 같다. */
function contactEmail(row: ProfileMatch): string | null {
  if (row.member_type !== "teacher" && isSyntheticEmail(row.email)) return null;
  return row.email;
}

/** 이메일도 선생님 아이디도 없는 행은 보여 줄 것이 없어, 번호를 고르기 전에 뺀다. */
function showable(rows: ProfileMatch[] | null): ProfileMatch[] {
  return (rows ?? []).filter(
    (row) =>
      contactEmail(row) || (row.member_type === "teacher" && row.username),
  );
}

const guard = publicRoute({
  unhandledMessage: "계정 조회 중 오류가 발생했습니다.",
  logLabel: "find-account-by-phone",
  headers: { "Cache-Control": "no-store" },
});

export const findAccountByPhone = publicFactory
  .createApp()
  .post("/", guard, validate("json", findAccountByPhoneBody), async (c) => {
    const phone = normalizePhone(c.req.valid("json").phone);

    if (!isValidMobile(phone)) {
      throw new ProblemError(
        400,
        "휴대폰 번호 형식이 올바르지 않습니다.",
        FIND_ACCOUNT_ERROR.INVALID_PHONE,
      );
    }

    const supabase = c.var.supabaseAdmin();

    // 이 번호로 최근에 통과한 find_account 목적의 인증이 남아 있는지 본다.
    // consumed_at이 이미 찍혀 있으면 그 인증은 다른 조회에 이미 쓰인 것이다.
    const { data: verification, error: verificationError } = await supabase
      .from("phone_verifications")
      .select("id, verified_at")
      .eq("phone", phone)
      .eq("purpose", "find_account")
      .is("consumed_at", null)
      .not("verified_at", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (verificationError) throw verificationError;

    const verifiedAtMs = verification?.verified_at
      ? new Date(verification.verified_at).getTime()
      : 0;

    if (!verification || Date.now() - verifiedAtMs > VERIFICATION_WINDOW_MS) {
      throw new ProblemError(
        401,
        "휴대폰 인증을 먼저 완료해 주세요.",
        FIND_ACCOUNT_ERROR.PHONE_NOT_VERIFIED,
      );
    }

    // 조회 전에 바로 소비 처리한다, 아래에서 실패하더라도 같은 인증으로
    // 반복 조회하게 두는 것보다, 새로 인증받게 하는 쪽이 안전하다.
    // 아직 소비되지 않은 건만 고친다. 동시 요청 중 이 갱신에서 한 행을 얻은 요청만 계정을 본다.
    const { data: consumed, error: consumeError } = await supabase
      .from("phone_verifications")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", verification.id)
      .is("consumed_at", null)
      .select("id");

    if (consumeError) throw consumeError;

    if (consumed?.length !== 1) {
      throw new ProblemError(
        401,
        "휴대폰 인증을 먼저 완료해 주세요.",
        FIND_ACCOUNT_ERROR.PHONE_NOT_VERIFIED,
      );
    }

    const hyphenated = toHyphenated(phone);

    // 두 읽기는 같은 번호로 정해져 함께 시작한다. 학부모 번호 결과는 본인 번호 계정이 하나도 없을 때만 쓴다.
    const byPhoneRead = startEarly(
      supabase
        .from("profiles")
        .select(
          "email, username, member_type, tenants!profiles_tenant_id_fkey(name)",
        )
        .not("member_type", "is", null)
        .or(`phone.eq.${phone},phone.eq.${hyphenated}`)
        .returns<ProfileMatch[]>(),
    );
    const byGuardianPhoneRead = startEarly(
      supabase
        .from("profiles")
        .select(
          "email, username, member_type, tenants!profiles_tenant_id_fkey(name)",
        )
        .not("member_type", "is", null)
        .or(`guardian_phone.eq.${phone},guardian_phone.eq.${hyphenated}`)
        .returns<ProfileMatch[]>(),
    );

    const { data: byPhone, error: byPhoneError } = await byPhoneRead;

    if (byPhoneError) throw byPhoneError;

    let matches = showable(byPhone);
    let via: "phone" | "guardian_phone" = "phone";

    if (matches.length === 0) {
      const { data: byGuardianPhone, error: byGuardianPhoneError } =
        await byGuardianPhoneRead;

      if (byGuardianPhoneError) throw byGuardianPhoneError;

      matches = showable(byGuardianPhone);
      via = "guardian_phone";
    }

    const emails = matches
      .map(contactEmail)
      .filter((email): email is string => Boolean(email));

    const [firstEmail] = emails;
    if (firstEmail === undefined) {
      return c.json({
        found: false,
        detail: "해당 번호로 등록된 계정이 없습니다.",
      } satisfies Response);
    }

    return c.json({
      found: true,
      masked_email: maskEmail(firstEmail),
      masked_emails: emails.map(maskEmail),
      accounts: matches.flatMap((row): FoundAccount[] => {
        const tenantName = row.tenants?.name ?? null;
        if (row.member_type === "teacher" && row.username)
          return [{ maskedId: maskUsername(row.username), tenantName }];
        const email = contactEmail(row);
        if (!email) return [];
        return [{ maskedEmail: maskEmail(email), tenantName }];
      }),
      via,
    } satisfies Response);
  })
  .all("/", methodNotAllowed("POST"));
