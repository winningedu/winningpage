// 카카오 /v2/user/me 의 kakao_account 를 가입 미리 채움 값으로 바꾼다.

import { describe, expect, test } from "vitest";
import {
  mobileDigits,
  solarBirthDate,
  toPrefill,
  verifiedEmail,
} from "#api/_lib/auth/kakao/profile.js";

describe("mobileDigits", () => {
  test.each([
    ["+82 10-1234-5678", "01012345678"],
    ["+82 11-123-4567", "0111234567"],
    ["+82 16-1234-5678", "01612345678"],
  ])("%s 는 %s", (raw, digits) => {
    expect(mobileDigits(raw)).toBe(digits);
  });

  test.each([
    ["없음", undefined],
    ["null", null],
    ["빈 값", ""],
    ["국가번호 없음", "010-1234-5678"],
    ["다른 국가", "+1 202-555-0100"],
    ["유선", "+82 2-123-4567"],
    ["자리수 부족", "+82 10-123-45"],
  ])("%s 는 null 이고 문자 인증을 그대로 받는다", (_name, raw) => {
    expect(mobileDigits(raw)).toBeNull();
  });
});

describe("solarBirthDate", () => {
  test("양력이고 있는 날짜면 YYYY-MM-DD", () => {
    expect(solarBirthDate("2010", "0305", "SOLAR")).toBe("2010-03-05");
    expect(solarBirthDate("2012", "0229", "SOLAR")).toBe("2012-02-29");
  });

  test.each([
    ["음력", "2010", "0305", "LUNAR"],
    ["양음력 모름", "2010", "0305", undefined],
    ["출생 연도 없음", undefined, "0305", "SOLAR"],
    ["생일 없음", "2010", undefined, "SOLAR"],
    ["없는 날짜", "2011", "0229", "SOLAR"],
    ["13월", "2010", "1301", "SOLAR"],
    ["형식 아님", "10", "35", "SOLAR"],
  ])("%s 이면 null", (_name, year, mmdd, type) => {
    expect(solarBirthDate(year, mmdd, type)).toBeNull();
  });
});

describe("verifiedEmail", () => {
  test("인증되고 유효한 이메일은 소문자로 다듬어 준다", () => {
    expect(
      verifiedEmail({
        email: " Kid@Example.COM ",
        is_email_valid: true,
        is_email_verified: true,
      }),
    ).toBe("kid@example.com");
  });

  test.each([
    ["이메일 없음", { is_email_valid: true, is_email_verified: true }],
    [
      "빈 이메일",
      { email: " ", is_email_valid: true, is_email_verified: true },
    ],
    [
      "인증 안 됨",
      { email: "a@b.c", is_email_valid: true, is_email_verified: false },
    ],
    [
      "유효하지 않음",
      { email: "a@b.c", is_email_valid: false, is_email_verified: true },
    ],
    ["인증 정보 없음", { email: "a@b.c" }],
    [
      "선생님 합성 도메인",
      {
        email: " T01@Teacher.Schoolmentor.KR ",
        is_email_valid: true,
        is_email_verified: true,
      },
    ],
  ])("%s 이면 null", (_name, account) => {
    expect(verifiedEmail(account)).toBeNull();
  });
});

describe("toPrefill", () => {
  test("이름, 휴대폰, 생년월일, 성별을 채운다", () => {
    expect(
      toPrefill({
        name: " 김하늘 ",
        phone_number: "+82 10-1234-5678",
        birthyear: "2009",
        birthday: "1124",
        birthday_type: "SOLAR",
        gender: "female",
      }),
    ).toEqual({
      name: "김하늘",
      phone: "01012345678",
      birthDate: "2009-11-24",
      gender: "female",
    });
  });

  test("없거나 모르는 값은 null 이다(성별은 선택 동의라 없을 수 있다)", () => {
    expect(toPrefill({ name: " ", gender: "other" })).toEqual({
      name: null,
      phone: null,
      birthDate: null,
      gender: null,
    });
    expect(toPrefill({ gender: "male" }).gender).toBe("male");
  });
});
