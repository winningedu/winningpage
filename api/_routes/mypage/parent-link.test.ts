// POST, DELETE /api/mypage/parent-link: 학부모의 자녀 연결(request_parent_link)과 연결 해제(revoke_parent_link). 둘 다 호출자 토큰의 클라이언트로 불러 auth.uid() 가 판정한다.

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
import { parentLink } from "#api/_routes/mypage/parent-link.js";

const app = createRootApp().route("/api/mypage/parent-link", parentLink);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
  path = "/api/mypage/parent-link",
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

const QA_MESSAGE = "QA 계정이라 이 기능은 작동하지 않아요.";
const LINK_ID = "0b1f6c1e-2a43-4d3e-9a52-6f1f6e2b7c11";
const rpcError = (message: string) => new Error(message);

describe("POST /api/mypage/parent-link", () => {
  test("토큰이 없으면 401 이다", async () => {
    const r = await call("POST", { code: "ABC234" }, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("코드가 문자열이 아니면 400 이다", async () => {
    const r = await call("POST", {});

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 request_parent_link 를 불러 연결 결과를 돌려준다", async () => {
    kit.rpc.request_parent_link = {
      data: {
        ok: true,
        link_id: LINK_ID,
        status: "approved",
        student_name: "김자녀",
      },
      error: null,
    };

    const r = await call("POST", { code: "ABC234" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      link_id: LINK_ID,
      status: "approved",
      student_name: "김자녀",
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "request_parent_link",
        args: { p_code: "ABC234" },
        chain: [],
      },
    ]);
  });

  test.each([
    ["not_a_parent", 403],
    ["invalid_code_format", 400],
    ["link_code_not_found", 404],
    ["cannot_link_self", 400],
    ["student_already_linked", 409],
    ["link_already_requested", 409],
  ])("RPC 사유 %s 는 %i 이고 같은 code 로 돌려준다", async (reason, status) => {
    kit.rpc.request_parent_link = { data: null, error: rpcError(reason) };

    const r = await call("POST", { code: "ABC234" });

    expect(r.status).toBe(status);
    expect(r.body).toMatchObject({ code: reason });
  });

  test("QA 계정 보호 문구는 403 QA_ACCOUNT_RESTRICTED 다", async () => {
    kit.rpc.request_parent_link = { data: null, error: rpcError(QA_MESSAGE) };

    const r = await call("POST", { code: "ABC234" });

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "QA_ACCOUNT_RESTRICTED",
      detail: QA_MESSAGE,
    });
  });

  test("모르는 오류는 사유 문구를 싣지 않고 500 이다", async () => {
    kit.rpc.request_parent_link = {
      data: null,
      error: rpcError("secret internals"),
    };

    const r = await call("POST", { code: "ABC234" });

    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("secret internals");
  });

  test("RPC 결과를 읽을 수 없으면 500 이다", async () => {
    kit.rpc.request_parent_link = { data: { ok: true }, error: null };

    const r = await call("POST", { code: "ABC234" });

    expect(r.status).toBe(500);
  });
});

describe("DELETE /api/mypage/parent-link/:linkId", () => {
  const del = (headers?: Record<string, string>, id = LINK_ID) =>
    call("DELETE", undefined, headers, `/api/mypage/parent-link/${id}`);

  test("토큰이 없으면 401 이다", async () => {
    const r = await del({});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("uuid 가 아니면 400 이고 RPC 를 부르지 않는다", async () => {
    const r = await del(AUTH, "not-a-uuid");

    expect(r.status).toBe(400);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 revoke_parent_link 를 불러 해제 결과를 돌려준다", async () => {
    kit.rpc.revoke_parent_link = {
      data: { ok: true, link_id: LINK_ID, status: "revoked" },
      error: null,
    };

    const r = await del();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ link_id: LINK_ID, status: "revoked" });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "revoke_parent_link",
        args: { p_link_id: LINK_ID },
        chain: [],
      },
    ]);
  });

  test("남의 연결이거나 없는 연결은 RPC 가 link_not_found 라 404 다", async () => {
    kit.rpc.revoke_parent_link = {
      data: null,
      error: rpcError("link_not_found"),
    };

    const r = await del();

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "link_not_found" });
  });

  test("이미 해제된 연결은 409 link_not_active 다", async () => {
    kit.rpc.revoke_parent_link = {
      data: null,
      error: rpcError("link_not_active"),
    };

    const r = await del();

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "link_not_active" });
  });

  test("모르는 오류는 500 이다", async () => {
    kit.rpc.revoke_parent_link = { data: null, error: rpcError("boom") };

    const r = await del();

    expect(r.status).toBe(500);
  });

  test("GET 은 405 와 Allow 를 준다", async () => {
    const r = await call(
      "GET",
      undefined,
      AUTH,
      `/api/mypage/parent-link/${LINK_ID}`,
    );

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("DELETE");
  });
});
