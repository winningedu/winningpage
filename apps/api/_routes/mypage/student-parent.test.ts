// GET /api/mypage/student-parent: 학생이 연결된 학부모(fn_student_parent)를 호출자 토큰의 클라이언트로 읽는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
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
import { studentParent } from "#api/_routes/mypage/student-parent.js";

const app = createRootApp().route("/api/mypage/student-parent", studentParent);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
  path = "/api/mypage/student-parent",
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

const ROW = {
  link_id: "l1",
  parent_profile_id: "parent-1",
  link_status: "approved",
  linked_at: "2026-11-01T00:00:00Z",
  parent_name: "김학부모",
};

describe("GET /api/mypage/student-parent", () => {
  test("토큰이 없으면 401 이고 아무것도 부르지 않는다", async () => {
    const r = await call("GET", undefined, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 인자 없이 RPC 를 불러 화면이 쓰는 칸만 돌려준다", async () => {
    kit.rpc.fn_student_parent = { data: [ROW], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          link_id: "l1",
          link_status: "approved",
          linked_at: "2026-11-01T00:00:00Z",
          parent_name: "김학부모",
        },
      ],
    });
    expect(kit.calls).toEqual([
      { token: GOOD_TOKEN, kind: "rpc", name: "fn_student_parent", chain: [] },
    ]);
  });

  test("연결이 없으면 빈 목록이다", async () => {
    kit.rpc.fn_student_parent = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
  });

  test("RPC 오류는 500 이다", async () => {
    kit.rpc.fn_student_parent = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
