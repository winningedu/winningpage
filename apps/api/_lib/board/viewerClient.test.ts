// 조회수 RPC 클라이언트: anon EXECUTE 를 걷었으므로 서버 secret 키로 부르고, 중복 판정 재료인 보는 사람의 IP 만 싣는다.
import { afterEach, describe, expect, test, vi } from "vitest";

const calls = vi.hoisted(() => [] as unknown[][]);

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    calls.push(args);
    return {};
  },
}));

import { createSupabaseViewerClient } from "#api/_lib/board/viewerClient.js";

afterEach(() => {
  calls.length = 0;
  vi.unstubAllEnvs();
});

describe("createSupabaseViewerClient", () => {
  test("secret 키로 만들고 x-forwarded-for 만 싣는다", () => {
    vi.stubEnv("WINNING_SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SECRET_KEY", "secret-key");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "publishable-key");

    createSupabaseViewerClient({ ip: "203.0.113.9" });

    expect(calls).toHaveLength(1);
    const [url, key, options] = calls[0] as [
      string,
      string,
      { global: { headers: Record<string, string> } },
    ];
    expect(url).toBe("https://db.example");
    expect(key).toBe("secret-key");
    expect(options.global.headers).toEqual({
      "x-forwarded-for": "203.0.113.9",
    });
  });

  test("secret 키가 없으면 설정 오류로 던진다", () => {
    vi.stubEnv("WINNING_SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");

    expect(() => createSupabaseViewerClient({ ip: "203.0.113.9" })).toThrow();
  });
});
