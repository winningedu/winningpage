// GET, DELETE /api/auth/kakao/pending 계약 검증. 미리 채울 값(카카오 회원번호 제외)과 지우기.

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
import { pending } from "./pending.js";

const app = createRootApp().route("/api/auth/kakao/pending", pending);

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

const PENDING = {
  mode: "signup" as const,
  email: "sky@example.com",
  name: "김하늘",
  phone: "01012345678",
  birthDate: "2008-03-04",
  gender: "female" as const,
  kakaoId: 4012345678,
};

const call = (method: string, cookie?: string) =>
  app.request("/api/auth/kakao/pending", {
    method,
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

describe("GET /api/auth/kakao/pending", () => {
  test("미리 채울 값을 주고 카카오 회원번호는 주지 않는다", async () => {
    const response = await call(
      "GET",
      `kakao_pending=${seal("pending", PENDING)}`,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      mode: "signup",
      email: "sky@example.com",
      name: "김하늘",
      phone: "01012345678",
      birthDate: "2008-03-04",
      gender: "female",
    });
    // 읽기만 한다. 쿠키는 가입 제출이나 지우기까지 남는다.
    expect(setCookie(response, "kakao_pending")).toBeUndefined();
  });

  test("link 모드는 이메일만 있다", async () => {
    const link = {
      ...PENDING,
      mode: "link" as const,
      name: null,
      phone: null,
      birthDate: null,
      gender: null,
    };
    const response = await call(
      "GET",
      `kakao_pending=${seal("pending", link)}`,
    );
    expect(await response.json()).toEqual({
      mode: "link",
      email: "sky@example.com",
      name: null,
      phone: null,
      birthDate: null,
      gender: null,
    });
  });

  test("쿠키가 없거나 만료면 401 KAKAO_PENDING_MISSING", async () => {
    const none = await call("GET");
    expect(none.status).toBe(401);
    expect(await none.json()).toMatchObject({ code: "KAKAO_PENDING_MISSING" });
    const old = seal("pending", PENDING, Date.now() - 1_801_000);
    expect((await call("GET", `kakao_pending=${old}`)).status).toBe(401);
  });
});

describe("DELETE /api/auth/kakao/pending", () => {
  test("204 이고 쿠키를 지운다(쿠키가 없어도)", async () => {
    for (const cookie of [
      `kakao_pending=${seal("pending", PENDING)}`,
      undefined,
    ]) {
      const response = await call("DELETE", cookie);
      expect(response.status).toBe(204);
      expect(setCookie(response, "kakao_pending")).toContain("Max-Age=0");
    }
  });

  test("POST 는 405, Allow: DELETE, GET, HEAD", async () => {
    const response = await call("POST");
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("DELETE, GET, HEAD");
  });
});
