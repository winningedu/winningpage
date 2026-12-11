// GET, POST /api/auth/kakao/unlink-webhook 계약 검증. 카카오 연결 끊기 알림. 헤더가 틀릴 때만 401, 그 밖은 늘 200.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (...keys: string[]) => {
    for (const key of keys) if (process.env[key]) return process.env[key];
    return "";
  },
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { unlinkWebhook } from "#api/_routes/auth/kakao/unlink-webhook.js";

const app = createRootApp().route(
  "/api/auth/kakao/unlink-webhook",
  unlinkWebhook,
);

const ENV = {
  KAKAO_REST_API_KEY: "rest-key",
  KAKAO_CLIENT_SECRET: "client-secret",
  KAKAO_ADMIN_KEY: "admin-key",
  KAKAO_SIGNING_SECRET: "s".repeat(44),
  PUBLIC_SITE_URL: "https://www.winning.example",
  SUPABASE_URL: "http://127.0.0.1:54421",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

const PATH = "/api/auth/kakao/unlink-webhook";
const AUTH = { authorization: "KakaoAK admin-key" };
const QUERY = "app_id=1&user_id=4012345678&referrer_type=UNLINK_FROM_APPS";

const getHook = (headers: Record<string, string> = AUTH, query = QUERY) =>
  app.request(`${PATH}?${query}`, { headers });

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("unlink-webhook", () => {
  test("GET: 카카오 회원번호의 연결 행을 지우고 200", async () => {
    const response = await getHook();
    expect(response.status).toBe(200);
    expect(kit.state.deletes).toEqual([
      { table: "kakao_links", filters: { kakao_id: 4012345678 } },
    ]);
  });

  test("POST: form 본문도 읽는다", async () => {
    const response = await app.request(PATH, {
      method: "POST",
      headers: { ...AUTH, "content-type": "application/x-www-form-urlencoded" },
      body: QUERY,
    });
    expect(response.status).toBe(200);
    expect(kit.state.deletes).toEqual([
      { table: "kakao_links", filters: { kakao_id: 4012345678 } },
    ]);
  });

  test.each([
    ["헤더 없음", {}],
    ["다른 키", { authorization: "KakaoAK other-key" }],
    ["접두 없음", { authorization: "admin-key" }],
  ])("%s 이면 401 이고 지우지 않는다", async (_name, headers) => {
    const response = await getHook(headers);
    expect(response.status).toBe(401);
    expect(kit.state.deletes).toEqual([]);
  });

  test("KAKAO_ADMIN_KEY 가 없으면 500 이고 지우지 않는다", async () => {
    vi.stubEnv("KAKAO_ADMIN_KEY", "");
    const response = await getHook({ authorization: "KakaoAK " });
    expect(response.status).toBe(500);
    expect(kit.state.deletes).toEqual([]);
  });

  test.each([
    "app_id=1",
    "user_id=abc",
    "user_id=-5",
    "user_id=99999999999999999999",
  ])("회원번호가 없거나 정수가 아니면(%s) 지우지 않고 200", async (query) => {
    const response = await getHook(AUTH, query);
    expect(response.status).toBe(200);
    expect(kit.state.deletes).toEqual([]);
  });

  test("로그에 카카오 회원번호 원문을 남기지 않는다(성공, 실패 모두)", async () => {
    await getHook();
    kit.state.deleteErrors.kakao_links = { message: "boom" };
    await getHook();
    const lines = [console.error, console.warn, console.info]
      .flatMap((fn) => vi.mocked(fn).mock.calls)
      .map((call) => call.map(String).join(" "));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain("4012345678");
  });

  test("행을 지웠으면 감사 로그 한 줄(source webhook, 회원번호는 HMAC)", async () => {
    kit.state.rows.kakao_links = (f) =>
      f.kakao_id === 4012345678 ? [{ user_id: "u1" }] : [];
    await getHook();
    const audits = vi
      .mocked(console.info)
      .mock.calls.map((call) => String(call[0]))
      .filter((line) => line.includes('"kakao_link"'))
      .map((line) => JSON.parse(line) as unknown);
    expect(audits).toEqual([
      {
        audit: "kakao_link",
        event: "unlink",
        source: "webhook",
        userId: "u1",
        kakaoIdHash: expect.stringMatching(/^[0-9a-f]{32}$/),
        outcome: "unlinked",
      },
    ]);
  });

  test("지운 행이 없으면 감사 로그가 없다", async () => {
    kit.state.rows.kakao_links = () => [];
    await getHook();
    const audits = vi
      .mocked(console.info)
      .mock.calls.map((call) => String(call[0]))
      .filter((line) => line.includes('"kakao_link"'));
    expect(audits).toEqual([]);
  });

  test("지우기가 실패해도 200(로그만)", async () => {
    kit.state.deleteErrors.kakao_links = { message: "boom" };
    const response = await getHook();
    expect(response.status).toBe(200);
    expect(console.error).toHaveBeenCalled();
  });

  test("HEAD 는 405 이고 Allow 에 HEAD 가 없다", async () => {
    const response = await app.request(`${PATH}?${QUERY}`, {
      method: "HEAD",
      headers: AUTH,
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST");
    expect(kit.state.deletes).toEqual([]);
  });

  test("PUT 은 405", async () => {
    const response = await app.request(PATH, { method: "PUT", headers: AUTH });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST");
  });
});
