// POST /api/mypage/program-entry: 이용개시 시작 로그. 호출자 토큰의 클라이언트로 fn_mark_program_entry 를 부른다(대상은 늘 토큰의 사용자).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
} from "#api/_lib/mypage/mypage.testkit.js";

const qa = vi.hoisted(() => ({ blocked: false, calls: [] as string[] }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

vi.mock("#api/_lib/adminAuth.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("#api/_lib/adminAuth.js")>();
  const { QaBlockedError } = await import("#api/_lib/qaAccount.js");
  return {
    ...actual,
    assertNotQaAdminWrite: async (_admin: unknown, userId: string) => {
      qa.calls.push(userId);
      if (qa.blocked) throw new QaBlockedError("QA_ACCOUNT_READ_ONLY");
    },
  };
});

import { createRootApp } from "#api/_lib/hono/root.js";
import { programEntry } from "#api/_routes/mypage/program-entry.js";

const app = createRootApp().route("/api/mypage/program-entry", programEntry);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
) => {
  const res = await app.request("/api/mypage/program-entry", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  kit.reset();
  qa.blocked = false;
  qa.calls = [];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/mypage/program-entry", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("POST", { program_key: "target" }, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("program_key 로 fn_mark_program_entry 를 호출자 토큰의 클라이언트로 부른다", async () => {
    const r = await call("POST", { program_key: "target" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ program_key: "target" });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_mark_program_entry",
        args: { p_program_key: "target" },
        chain: [],
      },
    ]);
    expect(qa.calls).toEqual([ME]);
  });

  test("program_key 가 없거나 비면 400 이다", async () => {
    expect((await call("POST", {})).status).toBe(400);
    expect((await call("POST", { program_key: "" })).status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("QA 관리자 계정의 쓰기는 403 이고 RPC 를 부르지 않는다", async () => {
    qa.blocked = true;

    const r = await call("POST", { program_key: "target" });

    expect(r.status).toBe(403);
    expect(kit.calls).toEqual([]);
  });

  test("RPC 오류는 500 이다", async () => {
    kit.rpc.fn_mark_program_entry = { data: null, error: new Error("boom") };

    const r = await call("POST", { program_key: "target" });

    expect(r.status).toBe(500);
  });

  test("GET 은 405 다(부수 효과가 있는 쓰기는 POST 하나뿐이다)", async () => {
    const r = await call("GET");

    expect(r.status).toBe(405);
    expect(kit.calls).toEqual([]);
  });
});
