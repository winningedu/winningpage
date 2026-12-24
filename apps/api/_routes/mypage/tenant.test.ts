// GET, POST /api/mypage/tenant: 내 소속 조회(fn_my_tenant)와 소속코드로 1회 설정(fn_set_my_tenant).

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
import { tenant } from "#api/_routes/mypage/tenant.js";

const app = createRootApp().route("/api/mypage/tenant", tenant);

const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

const call = async (
  method: string,
  body?: unknown,
  headers: Record<string, string> = AUTH,
  path = "/api/mypage/tenant",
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
const rpcError = (message: string, code: string) =>
  Object.assign(new Error(message), { code });

describe("GET /api/mypage/tenant", () => {
  test("토큰이 없으면 401 이다", async () => {
    const r = await call("GET", undefined, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("소속이 있으면 이름만 돌려준다(id 는 싣지 않는다)", async () => {
    kit.rpc.fn_my_tenant = {
      data: [{ id: "t1", name: "가온학원" }],
      error: null,
    };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ tenant: { name: "가온학원" } });
    expect(kit.calls).toEqual([
      { token: GOOD_TOKEN, kind: "rpc", name: "fn_my_tenant", chain: [] },
    ]);
  });

  test("소속이 없으면 tenant 가 null 이다", async () => {
    kit.rpc.fn_my_tenant = { data: [], error: null };

    const r = await call("GET");

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ tenant: null });
  });

  test("RPC 오류는 500 이다", async () => {
    kit.rpc.fn_my_tenant = { data: null, error: new Error("boom") };

    const r = await call("GET");

    expect(r.status).toBe(500);
  });
});

describe("POST /api/mypage/tenant", () => {
  test("토큰이 없으면 401 이다", async () => {
    const r = await call("POST", { code: "ABCD2345" }, {});

    expect(r.status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("코드가 없으면 400 이고 RPC 를 부르지 않는다", async () => {
    const r = await call("POST", {});

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰으로 fn_set_my_tenant 를 불러 소속명을 돌려준다", async () => {
    kit.rpc.fn_set_my_tenant = {
      data: [{ tenant_id: "t1", name: "가온학원" }],
      error: null,
    };

    const r = await call("POST", { code: "ABCD2345" });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ name: "가온학원" });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_set_my_tenant",
        args: { p_code: "ABCD2345" },
        chain: [],
      },
    ]);
  });

  test("0행은 없는 코드라 404 tenant_code_not_found 다", async () => {
    kit.rpc.fn_set_my_tenant = { data: [], error: null };

    const r = await call("POST", { code: "ZZZZ2345" });

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "tenant_code_not_found" });
  });

  test("WC197(프리미엄 기관 코드)은 쓸 수 없는 코드라 404 tenant_code_not_found 다", async () => {
    kit.rpc.fn_set_my_tenant = {
      data: null,
      error: rpcError("premium", "WC197"),
    };

    const r = await call("POST", { code: "ABCD2345" });

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "tenant_code_not_found" });
  });

  test("WC071 은 409 tenant_already_set 이다", async () => {
    kit.rpc.fn_set_my_tenant = {
      data: null,
      error: rpcError("already", "WC071"),
    };

    const r = await call("POST", { code: "ABCD2345" });

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "tenant_already_set" });
  });

  test("WC100 은 409 tenant_other_enrollment 다", async () => {
    kit.rpc.fn_set_my_tenant = {
      data: null,
      error: rpcError("other_tenant_enrollment", "WC100"),
    };

    const r = await call("POST", { code: "ABCD2345" });

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "tenant_other_enrollment" });
  });

  test("WC068 은 429 too_many_tenant_attempts 다", async () => {
    kit.rpc.fn_set_my_tenant = {
      data: null,
      error: rpcError("too many", "WC068"),
    };

    const r = await call("POST", { code: "ABCD2345" });

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ code: "too_many_tenant_attempts" });
  });

  test("WC103 은 403 QA_ACCOUNT_RESTRICTED 이고 QA 안내 문구를 싣는다", async () => {
    kit.rpc.fn_set_my_tenant = {
      data: null,
      error: rpcError(QA_MESSAGE, "WC103"),
    };

    const r = await call("POST", { code: "ABCD2345" });

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "QA_ACCOUNT_RESTRICTED",
      detail: QA_MESSAGE,
    });
  });

  test("그 밖의 오류는 500 이다", async () => {
    kit.rpc.fn_set_my_tenant = { data: null, error: rpcError("boom", "XX000") };

    const r = await call("POST", { code: "ABCD2345" });

    expect(r.status).toBe(500);
  });

  test("PUT 은 405 와 Allow 를 준다", async () => {
    const r = await call("PUT");

    expect(r.status).toBe(405);
    expect(r.res.headers.get("allow")).toBe("GET, HEAD, POST");
  });
});
