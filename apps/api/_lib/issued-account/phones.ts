// 명단 번호의 형식과 학생 본인 번호 규칙. 판정과 발급이 함께 쓴다.

import { CARRIER_MOBILE_PATTERN } from "@winning/shared/common/phone.js";

export const digitsOf = (phone: string | null | undefined): string =>
  (phone ?? "").replace(/[^0-9]/g, "");

/** 빈 값은 null, 휴대폰 형식이 아니면 undefined, 맞으면 숫자만 돌려준다. */
export function mobileDigits(phone: string | null): string | null | undefined {
  const compact = (phone ?? "").replace(/[\s-]/g, "");
  if (!compact) return null;
  return CARRIER_MOBILE_PATTERN.test(compact) ? compact : undefined;
}

/** 학생 번호가 학부모 번호와 같으면 본인 번호가 없는 것으로 본다. */
export function ownNumber(
  phone: string | null,
  parentNumbers: readonly (string | null)[],
): string | null {
  return phone && parentNumbers.includes(phone) ? null : phone;
}
