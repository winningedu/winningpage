// 돈, 이용횟수, 쿠폰을 바꾸는 관리자 POST 는 Idempotency-Key 를 요구한다(소유자 결정 S3).
// 미들웨어 자체의 동작(409, 422, 키 풀기)은 api/_lib/hono/idempotency.test.ts 가 본다. 여기는 라우트마다 달렸는지만 본다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "../../_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown, audit: vi.fn() }));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("../../_lib/accessLog/adminWrite.js", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../_lib/accessLog/adminWrite.js")
  >()),
  scheduleAdminAudit: kit.audit,
}));

import { buildAdminAuditRow } from "../../_lib/accessLog/adminWrite.js";
import { app } from "../app.js";

const ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";

const ROUTES: [string, Record<string, string>][] = [
  ["/api/admin/growth-grant", {}],
  ["/api/admin/growth-recover", {}],
  ["/api/admin/inquiry-grant", {}],
  ["/api/admin/inquiry-recover", {}],
  ["/api/admin/selfeval-grant", {}],
  ["/api/admin/selfeval-recover", {}],
  ["/api/admin/service-credit-adjust", {}],
  ["/api/admin/coupons", {}],
  ["/api/admin/coupons/:id/grants", { id: ID }],
  ["/api/admin/coupons/grants/:id/revoke", { id: ID }],
  ["/api/admin/coupons/redemptions/:id/void", { id: ID }],
];

let fake: ReturnType<typeof createAdminFake>;

function setup(claim: unknown) {
  fake = createAdminFake({
    permissions: [
      "growthReports",
      "inquirySessions",
      "selfevalSessions",
      "serviceCreditAdjust",
      "coupons",
    ].map((resource_key) => ({ resource_key, level: "edit" })),
    rpcs: { fn_idempotency_claim: () => ({ data: claim, error: null }) },
  });
  kit.admin = fake;
}

beforeEach(() => {
  kit.audit.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe.each(ROUTES)("POST %s", (path, query) => {
  test("Idempotency-Key 가 없으면 400 IDEMPOTENCY_KEY_REQUIRED 이고 아무것도 쓰지 않는다", async () => {
    setup({ state: "claimed" });
    const r = await callRoute(
      { app, path },
      { method: "POST", query, body: {}, headers: { "idempotency-key": "" } },
    );
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(fake.rpcCalls).toEqual([]);
  });

  test("끝난 키는 저장한 응답을 돌려주고 처리하지 않는다", async () => {
    setup({ state: "done", status: 200, body: { replayed: true } });
    const r = await callRoute(
      { app, path },
      {
        method: "POST",
        query,
        body: {},
        headers: { "idempotency-key": "k-1" },
      },
    );
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ replayed: true });
    expect(fake.rpcCalls.map((call) => call.name)).toEqual([
      "fn_idempotency_claim",
    ]);
    expect(kit.audit).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ replay: true }),
    );
    expect(fake.rpcCalls[0]?.args).toMatchObject({
      p_user: "admin-1",
      p_key: "k-1",
    });
  });
});

describe("감사 행", () => {
  test("재생한 응답의 감사 행은 meta.replay 가 true 다", () => {
    const row = buildAdminAuditRow({
      req: {
        method: "POST",
        url: "/api/admin/growth-grant",
        headers: {},
        query: {},
      },
      statusCode: 200,
      actor: { userId: "admin-1", email: null },
      requestedKey: "growthReports",
      replay: true,
    });
    expect(row.meta).toMatchObject({ replay: true });
  });

  test("처음 처리한 요청의 감사 행에는 replay 가 없다", () => {
    const row = buildAdminAuditRow({
      req: {
        method: "POST",
        url: "/api/admin/growth-grant",
        headers: {},
        query: {},
      },
      statusCode: 200,
      actor: { userId: "admin-1", email: null },
      requestedKey: "growthReports",
    });
    expect(row.meta).not.toHaveProperty("replay");
  });
});
