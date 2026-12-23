// GET, POST /api/mypage/link-code: 학생 본인의 활성 연결코드 읽기와 재발급(reissue_link_code).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
  ME,
} from "#api/_lib/mypage/mypage.testkit.js";

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createAuthAdmin(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { linkCode } from "#api/_routes/mypage/link-code.js";

const app = createRootApp().route("/api/mypage/link-code", linkCode);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
  path = "/api/mypage/link-code",
) => {
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json(), res };
};

beforeEach(() => {
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("GET /api/mypage/link-code", () => {
  test("토큰이 없으면 401 이다", async () => {
    const r = await call("GET", undefined, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("토큰의 사용자 본인의 활성 코드만 읽는다", async () => {
    kit.rows.student_link_codes = { data: { code: "ABC234" }, error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ code: "ABC234" });
    expect(kit.calls).toHaveLength(1);
    expect(kit.calls[0]).toMatchObject({
      token: GOOD_TOKEN,
      name: "student_link_codes",
    });
    expect(kit.calls[0]?.chain).toContainEqual(["eq", ["student_id", ME]]);
    expect(kit.calls[0]?.chain).toContainEqual(["eq", ["is_active", true]]);
  });

  test("활성 코드가 없으면 code 가 null 이다", async () => {
    kit.rows.student_link_codes = { data: null, error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ code: null });
  });

  test("읽기 오류는 500 이다", async () => {
    kit.rows.student_link_codes = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });
});

describe("POST /api/mypage/link-code", () => {
  test("토큰이 없으면 401 이다", async () => {
    const r = await call("POST", undefined, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 reissue_link_code 를 불러 새 코드를 돌려준다", async () => {
    kit.rpc.reissue_link_code = {
      data: { ok: true, link_code: "NEW234", rejected_pending: 0 },
      error: null,
    };

    const r = await call("POST");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ code: "NEW234" });
    expect(kit.calls).toEqual([
      { token: GOOD_TOKEN, kind: "rpc", name: "reissue_link_code", chain: [] },
    ]);
  });

  test("학생이 아니면 403 not_a_student 다", async () => {
    kit.rpc.reissue_link_code = {
      data: null,
      error: new Error("not_a_student"),
    };

    const r = await call("POST");

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "not_a_student" });
  });

  test("다른 RPC 오류는 500 이다", async () => {
    kit.rpc.reissue_link_code = { data: null, error: new Error("boom") };

    const r = await call("POST");

    expect(r.status).toBe(500);
  });

  test("RPC 가 코드를 주지 않으면 500 이다", async () => {
    kit.rpc.reissue_link_code = { data: { ok: true }, error: null };

    const r = await call("POST");

    expect(r.status).toBe(500);
  });

  test("DELETE 는 405 와 Allow 를 준다", async () => {
    const r = await call("DELETE");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD, POST");
  });
});
