// POST /api/auth/kakao/start 계약 검증. 인가 주소와 state 쿠키, link 의 본인 토큰과 선생님 차단.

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

import { open } from "#api/_lib/auth/kakao/cookie.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { start } from "#api/_routes/auth/kakao/start.js";

const app = createRootApp().route("/api/auth/kakao/start", start);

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

async function post(body: unknown, headers: Record<string, string> = {}) {
  return app.request("/api/auth/kakao/start", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  kit.state.user = { id: "u1", email: "member@example.com" };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/auth/kakao/start", () => {
  test("login: 카카오 인가 주소를 주고 state 쿠키(10분)를 건다", async () => {
    const response = await post({ intent: "login" });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { authorizeUrl } = (await response.json()) as {
      authorizeUrl: string;
    };
    const url = new URL(authorizeUrl);
    expect(url.origin + url.pathname).toBe(
      "https://kauth.kakao.com/oauth/authorize",
    );
    expect(url.searchParams.get("client_id")).toBe("rest-key");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://www.winning.example/api/auth/kakao/callback",
    );
    expect(url.searchParams.get("response_type")).toBe("code");

    const line = setCookie(response, "__Host-kakao_state") ?? "";
    expect(line).toContain("HttpOnly");
    expect(line).toContain("Secure");
    expect(line).toContain("SameSite=Lax");
    expect(line).toContain("Path=/");
    expect(line).not.toContain("Max-Age");
    const state = open(
      "state",
      cookieValue(response, "__Host-kakao_state") ?? "",
    );
    expect(state).toEqual({
      nonce: url.searchParams.get("state"),
      intent: "login",
      userId: null,
    });
    // state 는 32 바이트 난수다(base64url 43자).
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test("요청마다 state 가 다르다", async () => {
    const a = await post({ intent: "signup" });
    const b = await post({ intent: "signup" });
    expect(cookieValue(a, "__Host-kakao_state")).not.toBe(
      cookieValue(b, "__Host-kakao_state"),
    );
    const stateOf = async (r: Response) =>
      new URL(
        ((await r.json()) as { authorizeUrl: string }).authorizeUrl,
      ).searchParams.get("state");
    expect(await stateOf(a)).not.toBe(await stateOf(b));
  });

  test("link: 토큰이 없으면 401 UNAUTHENTICATED 이고 쿠키를 걸지 않는다", async () => {
    const response = await post({ intent: "link" });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(setCookie(response, "__Host-kakao_state")).toBeUndefined();
  });

  test("link: 토큰이 잘못되면 401", async () => {
    kit.state.user = null;
    const response = await post(
      { intent: "link" },
      { authorization: "Bearer bad" },
    );
    expect(response.status).toBe(401);
  });

  test("link: 선생님은 403 KAKAO_TEACHER_NOT_ALLOWED", async () => {
    kit.state.rows.teachers = (f) =>
      f.profile_id === "u1" ? { profile_id: "u1" } : null;
    const response = await post(
      { intent: "link" },
      { authorization: "Bearer good" },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_TEACHER_NOT_ALLOWED",
    });
    expect(setCookie(response, "__Host-kakao_state")).toBeUndefined();
  });

  test("link: 관리자(admin_members)도 403 KAKAO_TEACHER_NOT_ALLOWED", async () => {
    kit.state.rows.admin_members = (f) =>
      f.profile_id === "u1" ? { profile_id: "u1" } : null;
    const response = await post(
      { intent: "link" },
      { authorization: "Bearer good" },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "KAKAO_TEACHER_NOT_ALLOWED",
    });
    expect(setCookie(response, "__Host-kakao_state")).toBeUndefined();
  });

  test("link: state 쿠키에 시작한 회원 id 를 넣는다", async () => {
    const response = await post(
      { intent: "link" },
      { authorization: "Bearer good" },
    );
    expect(response.status).toBe(200);
    expect(
      open("state", cookieValue(response, "__Host-kakao_state") ?? ""),
    ).toMatchObject({
      intent: "link",
      userId: "u1",
    });
  });

  test("카카오 환경변수가 없으면 500 INTERNAL_ERROR 이고 쿠키를 걸지 않는다", async () => {
    vi.stubEnv("KAKAO_REST_API_KEY", "");
    const response = await post({ intent: "login" });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "INTERNAL_ERROR" });
    expect(setCookie(response, "__Host-kakao_state")).toBeUndefined();
  });

  test("모르는 intent 는 400 VALIDATION_FAILED", async () => {
    const response = await post({ intent: "admin" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("GET 은 405, Allow: POST", async () => {
    const response = await app.request("/api/auth/kakao/start");
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
