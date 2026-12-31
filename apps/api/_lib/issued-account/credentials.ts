// 발급 아이디의 모양, 임시 비밀번호, Auth 에 넣는 아무도 모르는 비밀번호.

import { randomBytes, randomInt } from "node:crypto";
import {
  generateTempPassword,
  hashTempPassword,
} from "#api/_lib/console/teacherAccounts.js";

const ID_PREFIX = "wp";
// I 와 O 는 1, 0 과 헷갈려 뺀다.
const ID_LETTERS = "abcdefghjklmnpqrstuvwxyz";
const ID_LETTER_COUNT = 4;
const YEAR_DIGITS = /^\d{2}$/;
const TEMP_PASSWORD_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;

/** 소문자로 바꾼 아이디에 견준다. 와일드카드 글자가 없어 ilike 에 그대로 넣어도 된다. */
export const ISSUED_ID_PATTERN = new RegExp(
  `^${ID_PREFIX}\\d{2}[${ID_LETTERS}]{${ID_LETTER_COUNT}}$`,
);

/** yearDigits 는 학년도 끝 2자리다. 겹치는지는 Auth 와 DB 가 본다. */
export function newCredential(yearDigits: string) {
  if (!YEAR_DIGITS.test(yearDigits)) throw new Error("invalid year digits");
  const letters = Array.from(
    { length: ID_LETTER_COUNT },
    () => ID_LETTERS[randomInt(ID_LETTERS.length)] as string,
  ).join("");
  return {
    loginId: `${ID_PREFIX}${yearDigits}${letters.toUpperCase()}`,
    tempPassword: generateTempPassword(),
  };
}

/** DB 에 넣는 해시와 기한(UTC). */
export async function newTempSecret(tempPassword: string) {
  const expiresAt = new Date(
    Date.now() + TEMP_PASSWORD_LIFETIME_MS,
  ).toISOString();
  return { hash: await hashTempPassword(tempPassword), expiresAt };
}

// 접미사는 Auth 의 글자 종류 규칙을 채운다. 전체 47자라 72바이트 안이다.
export function randomAuthPassword(): string {
  return `${randomBytes(32).toString("base64url")}aA1!`;
}
