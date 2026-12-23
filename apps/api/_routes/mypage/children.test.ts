// GET /api/mypage/children: 학부모의 자녀 목록(fn_parent_children)을 호출자 토큰의 클라이언트로 읽는다.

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
import { children } from "#api/_routes/mypage/children.js";

const app = createRootApp().route("/api/mypage/children", children);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
  path = "/api/mypage/children",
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

const SERVICE = {
  program_key: "target",
  program_name: "목표관리",
  unlimited_period: false,
  expires_at: "2026-12-01T00:00:00Z",
  quota_total: 6,
  quota_used: 2,
  remaining: 4,
};
const ROW = {
  link_id: "l1",
  student_profile_id: "s1",
  link_status: "approved",
  linked_at: "2026-11-01T00:00:00Z",
  student_name: "김자녀",
  school_type: "고등학교",
  school_name: "가나고",
  services: [SERVICE],
};

describe("GET /api/mypage/children", () => {
  test("토큰이 없으면 401 이다", async () => {
    const r = await call("GET", undefined, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 인자 없이 RPC 를 불러 화면이 쓰는 칸만 돌려준다", async () => {
    kit.rpc.fn_parent_children = { data: [ROW], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          ...ROW,
          services: [
            {
              program_key: "target",
              program_name: "목표관리",
              unlimited_period: false,
              expires_at: "2026-12-01T00:00:00Z",
              remaining: 4,
            },
          ],
        },
      ],
    });
    expect(kit.calls).toEqual([
      { token: GOOD_TOKEN, kind: "rpc", name: "fn_parent_children", chain: [] },
    ]);
  });

  test("수락 전 연결은 services 가 빈 배열이다", async () => {
    kit.rpc.fn_parent_children = {
      data: [{ ...ROW, link_status: "pending", services: [] }],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      items: [{ link_status: "pending", services: [] }],
    });
  });

  test("자녀가 없으면 빈 목록이다", async () => {
    kit.rpc.fn_parent_children = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [] });
  });

  test("RPC 오류는 500 이다", async () => {
    kit.rpc.fn_parent_children = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("services 모양이 계약과 다르면 500 이다", async () => {
    kit.rpc.fn_parent_children = {
      data: [{ ...ROW, services: [{ program_key: 1 }] }],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });

  test("POST 는 405 와 Allow 를 준다", async () => {
    const r = await call("POST");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD");
  });
});
