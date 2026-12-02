// POST /api/auth/kakao/session 계약 검증. 세션 교환 쿠키를 한 번 돌려주고 지운다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));
vi.mock("../../../_lib/supabaseAdmin.js", () => ({
  getEnv: (...keys: string[]) => {
    for (const key of keys) if (process.env[key]) return process.env[key];
    return "";
  },
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { seal } from "../../../_lib/auth/kakao/cookie.js";
import { createRootApp } from "../../../_lib/hono/root.js";
import { session } from "./session.js";

const app = createRootApp().route("/api/auth/kakao/session", session);

const ENV = {
  KAKAO_REST_API_KEY: "rest-key",
  KAKAO_CLIENT_SECRET: "client-secret",
  KAKAO_ADMIN_KEY: "admin-key",
  KAKAO_SIGNING_SECRET: "s".repeat(44),
  PUBLIC_SITE_URL: "https://www.winning.example",
  SUPABASE_URL: "http://127.0.0.1:54421",
  SUPABASE_SECRET_KEY: "sb_secret_test",
};

/** 응답의 Set-Cookie 한 줄(이름으로 찾는다). */
function setCookie(response: Response, name: string): string | undefined {
  return response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${name}=`));
}

/** Set-Cookie 의 값 부분. */
function cookieValue(response: Response, name: string): string | undefined {
  return setCookie(response, name)
    ?.slice(name.length + 1)
    .split(";")[0];
}

const SESSION = {
  access_token: "at",
  refresh_token: "rt",
  expires_at: 1767225600,
};

const post = (cookie?: string) =>
  app.request("/api/auth/kakao/session", {
    method: "POST",
    headers: cookie ? { cookie } : {},
  });

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/auth/kakao/session", () => {
  test("쿠키의 세션을 주고 쿠키를 지운다", async () => {
    const response = await post(`kakao_session=${seal("session", SESSION)}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ session: SESSION });
    const cleared = setCookie(response, "kakao_session") ?? "";
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).toContain("Path=/api/auth/kakao");
  });

  test("쿠키가 없으면 401 KAKAO_SESSION_MISSING", async () => {
    const response = await post();
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_SESSION_MISSING",
    });
  });

  test("다른 종류로 봉인한 값은 받지 않는다", async () => {
    const response = await post(`kakao_session=${seal("state", SESSION)}`);
    expect(response.status).toBe(401);
  });

  test("만료된 쿠키(60초)는 받지 않는다", async () => {
    const old = seal("session", SESSION, Date.now() - 61_000);
    const response = await post(`kakao_session=${old}`);
    expect(response.status).toBe(401);
  });

  test("GET 은 405, Allow: POST", async () => {
    const response = await app.request("/api/auth/kakao/session");
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
