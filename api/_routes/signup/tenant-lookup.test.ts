// POST /api/signup/tenant-lookup 계약 검증(스쿨멘토 가입 1단계, 소속코드 조회).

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

import { createRootApp } from "#api/_lib/hono/root.js";
import { tenantLookup } from "#api/_routes/signup/tenant-lookup.js";

const app = createRootApp().route("/api/signup/tenant-lookup", tenantLookup);

async function post(
  body: unknown,
  headers: Record<string, string> = { "x-forwarded-for": "9.9.9.9" },
) {
  const response = await app.request("/api/signup/tenant-lookup", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  kit.state = createKitState();
  process.env.SITE = "schoolmentor";
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.SITE;
  vi.restoreAllMocks();
});

describe("POST /api/signup/tenant-lookup", () => {
  test("SITE 가 schoolmentor 가 아니면 404 NOT_FOUND 이고 조회하지 않는다", async () => {
    delete process.env.SITE;
    const lookup = vi.fn();
    kit.state.rpc.fn_signup_tenant_lookup = lookup;

    const r = await post({ code: "ABC" });

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(lookup).not.toHaveBeenCalled();
  });

  test("요청 IP 를 알 수 없으면 400 CLIENT_IP_MISSING 이고 조회하지 않는다", async () => {
    const lookup = vi.fn();
    kit.state.rpc.fn_signup_tenant_lookup = lookup;

    const r = await post({ code: "ABC" }, {});

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "CLIENT_IP_MISSING" });
    expect(lookup).not.toHaveBeenCalled();
  });

  test("코드와 요청 IP 로 조회하고 기관 정보를 돌려준다", async () => {
    const calls: Record<string, unknown>[] = [];
    kit.state.rpc.fn_signup_tenant_lookup = (args) => {
      calls.push(args);
      return {
        data: [{ id: "t-1", name: "가나중학교", org_type: "학교" }],
        error: null,
      };
    };

    const r = await post({ code: " abc123 " });

    expect(calls).toEqual([{ p_code: "abc123", p_ip: "9.9.9.9" }]);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      tenantId: "t-1",
      name: "가나중학교",
      orgType: "학교",
    });
  });

  test("없는 코드는 404 TENANT_NOT_FOUND", async () => {
    kit.state.rpc.fn_signup_tenant_lookup = () => ({ data: [], error: null });

    const r = await post({ code: "nope" });

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "TENANT_NOT_FOUND" });
  });

  test("실패 10회 초과(WC068)는 429 로 바꾼다", async () => {
    kit.state.rpc.fn_signup_tenant_lookup = () => ({
      data: null,
      error: { code: "WC068" },
    });

    const r = await post({ code: "abc" });

    expect(r.status).toBe(429);
    expect(r.body).toMatchObject({ code: "WC068" });
  });

  test("코드가 문자열이 아니거나 비면 400 VALIDATION_FAILED 이고 조회하지 않는다", async () => {
    const lookup = vi.fn();
    kit.state.rpc.fn_signup_tenant_lookup = lookup;

    for (const body of [{}, { code: 12 }, { code: "   " }]) {
      const r = await post(body);
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  test("응답에 Cache-Control: no-store 를 싣는다", async () => {
    kit.state.rpc.fn_signup_tenant_lookup = () => ({
      data: [{ id: "t-1", name: "가나중학교", org_type: "학교" }],
      error: null,
    });
    const response = await app.request("/api/signup/tenant-lookup", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "9.9.9.9",
      },
      body: JSON.stringify({ code: "abc" }),
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
