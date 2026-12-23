// 카카오 /v2/user/me 의 kakao_account 를 읽어 가입 임시 보관 값으로 바꾼다. 개인정보는 로그에 남기지 않는다.
// 이메일은 카카오가 인증하고 유효하다고 한 것만 쓴다. 휴대폰은 +82 휴대폰 번호만, 생년월일은 양력만 미리 채운다.

import type { kakaoPendingResponseSchema } from "@winning/shared/auth/kakao.js";
import { CARRIER_MOBILE_PATTERN } from "@winning/shared/common/phone.js";
import { z } from "zod";
import { SYNTHETIC_DOMAIN } from "#api/_lib/auth/login.js";

type KakaoAccount = z.output<typeof kakaoAccountSchema>;
type Prefill = Pick<
  z.output<typeof kakaoPendingResponseSchema>,
  "name" | "phone" | "birthDate" | "gender"
>;

const optionalText = z.string().nullish();
const optionalFlag = z.boolean().nullish();

/** /v2/user/me 의 kakao_account 중 쓰는 칸. 동의하지 않은 칸은 오지 않는다. */
export const kakaoAccountSchema = z.looseObject({
  email: optionalText,
  is_email_valid: optionalFlag,
  is_email_verified: optionalFlag,
  name: optionalText,
  phone_number: optionalText,
  birthyear: optionalText,
  birthday: optionalText,
  birthday_type: optionalText,
  gender: optionalText,
});

/**
 * 카카오가 인증하고 유효하다고 한 이메일(소문자). 아니면 null 이고 카카오 가입을 막는다.
 * 선생님 아이디 로그인의 합성 도메인(SYNTHETIC_DOMAIN) 이메일도 null 이다(선생님 계정에 닿지 않게).
 */
export function verifiedEmail(account: KakaoAccount): string | null {
  const email = account.email?.trim().toLowerCase() ?? "";
  if (!email || email.endsWith(`@${SYNTHETIC_DOMAIN}`)) return null;
  if (account.is_email_verified !== true || account.is_email_valid !== true) {
    return null;
  }
  return email;
}

/** "+82 10-1234-5678" 은 "01012345678". +82 휴대폰 번호가 아니면 null. */
export function mobileDigits(raw: string | null | undefined): string | null {
  const text = raw?.trim() ?? "";
  if (!text.startsWith("+82")) return null;
  const local = `0${text.slice(3).replace(/[^0-9]/g, "")}`;
  return CARRIER_MOBILE_PATTERN.test(local) ? local : null;
}

/** 출생 연도(YYYY)와 생일(MMDD)이 있고 양력이며 실제 있는 날짜일 때만 YYYY-MM-DD. */
export function solarBirthDate(
  year: string | null | undefined,
  mmdd: string | null | undefined,
  type: string | null | undefined,
): string | null {
  if (type !== "SOLAR" || !year || !mmdd) return null;
  if (!/^[0-9]{4}$/.test(year) || !/^[0-9]{4}$/.test(mmdd)) return null;
  const y = Number(year);
  const m = Number(mmdd.slice(0, 2));
  const d = Number(mmdd.slice(2));
  const date = new Date(Date.UTC(y, m - 1, d));
  const exists =
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d;
  return exists ? `${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2)}` : null;
}

export function toPrefill(account: KakaoAccount): Prefill {
  const gender = account.gender;
  return {
    name: account.name?.trim() || null,
    phone: mobileDigits(account.phone_number),
    birthDate: solarBirthDate(
      account.birthyear,
      account.birthday,
      account.birthday_type,
    ),
    gender: gender === "male" || gender === "female" ? gender : null,
  };
}
