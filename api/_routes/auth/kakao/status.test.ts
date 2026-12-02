// GET /api/auth/kakao/status 계약 검증. 연결 여부와 비밀번호 유무(마이페이지).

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

import { createRootApp } from "../../../_lib/hono/root.js";
import { status } from "./status.js";

const app = createRootApp().route("/api/auth/kakao/status", status);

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

const get = (
  headers: Record<string, string> = { authorization: "Bearer good" },
) => app.request("/api/auth/kakao/status", { headers });

beforeEach(() => {
  kit.state = createKitState();
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  kit.state.user = { id: "u1", email: "member@example.com" };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/auth/kakao/status", () => {
  test("토큰이 없으면 401", async () => {
    const response = await get({});
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  test("연결됐고 비밀번호가 있다", async () => {
    kit.state.rows.kakao_links = (f) =>
      f.user_id === "u1" ? { kakao_id: 77 } : null;
    const calls: unknown[] = [];
    kit.state.rpc.fn_user_has_password = (args) => {
      calls.push(args);
      return { data: true, error: null };
    };
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ linked: true, hasPassword: true });
    expect(calls).toEqual([{ p_user_id: "u1" }]);
  });

  test("연결 없고 비밀번호 없음(카카오로 가입한 회원)", async () => {
    kit.state.rpc.fn_user_has_password = () => ({ data: false, error: null });
    const response = await get();
    expect(await response.json()).toEqual({
      linked: false,
      hasPassword: false,
    });
  });

  test("비밀번호 유무를 읽지 못하면 500(추측하지 않는다)", async () => {
    kit.state.rpc.fn_user_has_password = () => ({
      data: null,
      error: { code: "XX000" },
    });
    const response = await get();
    expect(response.status).toBe(500);
  });

  test("POST 는 405, Allow: GET, HEAD", async () => {
    const response = await app.request("/api/auth/kakao/status", {
      method: "POST",
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
  });
});
