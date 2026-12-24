// 로그용 카카오 회원번호 HMAC. 원래 번호가 로그에 남지 않게 하고, 같은 번호는 같은 값으로 묶어 볼 수 있게 한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { auditKakaoLink, hashKakaoId } from "#api/_lib/auth/kakao/audit.js";

beforeEach(() => {
  vi.stubEnv("KAKAO_SIGNING_SECRET", "s".repeat(44));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("hashKakaoId", () => {
  test("같은 번호는 같은 값, 다른 번호는 다른 값이고 원래 번호가 보이지 않는다", () => {
    const hash = hashKakaoId(4012345678);
    expect(hash).toMatch(/^[0-9a-f]{32}$/);
    expect(hashKakaoId(4012345678)).toBe(hash);
    expect(hashKakaoId(4012345679)).not.toBe(hash);
    expect(hash).not.toContain("4012345678");
  });

  test("비밀값이 다르면 값이 다르다", () => {
    const hash = hashKakaoId(4012345678);
    vi.stubEnv("KAKAO_SIGNING_SECRET", "t".repeat(44));
    expect(hashKakaoId(4012345678)).not.toBe(hash);
  });

  test("비밀값이 없으면 던지지 않고 unavailable", () => {
    vi.stubEnv("KAKAO_SIGNING_SECRET", "");
    expect(hashKakaoId(4012345678)).toBe("unavailable");
  });
});

describe("auditKakaoLink", () => {
  test("구조화 info 한 줄: 회원 id, 회원번호 HMAC, 출처, 결과(원문 번호 없음)", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    auditKakaoLink({
      event: "unlink",
      source: "withdraw",
      userId: "u1",
      kakaoId: 4012345678,
      outcome: "unlinked_local_only",
    });
    expect(info).toHaveBeenCalledTimes(1);
    const line = String(info.mock.calls[0]?.[0]);
    expect(JSON.parse(line)).toEqual({
      audit: "kakao_link",
      event: "unlink",
      source: "withdraw",
      userId: "u1",
      kakaoIdHash: hashKakaoId(4012345678),
      outcome: "unlinked_local_only",
    });
    expect(line).not.toContain("4012345678");
  });
});
