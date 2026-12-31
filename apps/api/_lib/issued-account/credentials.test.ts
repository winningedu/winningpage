import { describe, expect, test, vi } from "vitest";
import { verifyTempPassword } from "#api/_lib/console/teacherAccounts.js";
import {
  ISSUED_ID_PATTERN,
  newCredential,
  newTempSecret,
  randomAuthPassword,
} from "#api/_lib/issued-account/credentials.js";

describe("발급 아이디와 임시 비밀번호", () => {
  test("아이디는 wp, 학년도 2자리, I 와 O 를 뺀 영문 대문자 4자리이고 로그인 서버의 모양에 맞는다", () => {
    for (let i = 0; i < 200; i++) {
      const { loginId, tempPassword } = newCredential("27");
      expect(loginId).toMatch(/^wp27[A-HJ-NP-Z]{4}$/);
      expect(ISSUED_ID_PATTERN.test(loginId.toLowerCase())).toBe(true);
      expect(tempPassword).toHaveLength(10);
    }
  });

  test.each(["7", "2027", "ab", ""])("학년도 %j 는 거절한다", (yearDigits) => {
    expect(() => newCredential(yearDigits)).toThrow();
  });

  test("해시는 그 비밀번호로만 맞고 기한은 지금부터 14일 뒤 UTC 다", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-01T00:00:00.000Z") });
    const pending = newTempSecret("Temp234!ab");
    vi.useRealTimers();
    const { hash, expiresAt } = await pending;

    expect(expiresAt).toBe("2027-01-15T00:00:00.000Z");
    expect(await verifyTempPassword("Temp234!ab", hash)).toBe(true);
    expect(await verifyTempPassword("Temp234!ac", hash)).toBe(false);
  });

  test("Auth 에 넣는 무작위 비밀번호는 매번 다르고 글자 규칙과 72바이트를 지킨다", () => {
    const password = randomAuthPassword();
    expect(password).not.toBe(randomAuthPassword());
    expect(password).toMatch(/[a-z].*[A-Z].*[0-9].*!$/);
    expect(Buffer.byteLength(password)).toBeLessThanOrEqual(72);
  });
});
