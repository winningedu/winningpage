// PATCH /api/admin/coupons/:id 의 기관 공용 코드 쿠폰(CPN-05#5) 등록 계약 검증.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  firstQuery,
  problemCode,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/coupons/:id" };

const ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const TENANT = "5b1e7f3c-2a10-4c55-9a52-0f6d1f8f9b11";

const ORG = {
  slug: "org-code",
  code: null,
  tenant_id: null,
  title: "기관 공용 코드",
  discount_type: "amount",
  discount_amount: 1000,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 0,
  is_active: true,
  stackable: false,
  grant_type: "auto",
  grant_on_signup: false,
  grant_on_first_order: false,
  grant_after_30_days: false,
  valid_days: null,
  no_expiry: false,
  valid_from: null,
  valid_until: null,
  max_uses_per_user: null,
  max_redemptions: 10,
  code_shape: "org",
  org_codes: [{ tenant_id: TENANT, code: "school-a", max_redemptions: 3 }],
  is_draft: false,
};

let coupons: Respond = () => ({ data: { id: ID, ...ORG }, error: null });

function setup() {
  kit.admin = createAdminFake({
    permissions: [{ resource_key: "coupons", level: "edit" }],
    tables: { coupons: (query) => coupons(query) },
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const patch = (body: unknown = ORG) =>
  callRoute(handler, { method: "PATCH", query: { id: ID }, body });

beforeEach(() => {
  coupons = () => ({ data: { id: ID, ...ORG }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PATCH /api/admin/coupons/:id 기관 공용 코드 쿠폰", () => {
  test("CPN-05#5.2 등록은 임시저장 중인 행만 고치고 기관 목록을 함께 보낸다", async () => {
    const admin = setup();
    expect((await patch()).status).toBe(200);
    const query = firstQuery(admin, "coupons");
    expect(callsOf(query, "eq").map((call) => call.args)).toEqual([
      ["id", ID],
      ["is_draft", true],
    ]);
    expect(
      (argsOf(query, "update") as [{ org_codes: unknown }])[0].org_codes,
    ).toEqual(ORG.org_codes);
  });

  test("CPN-05#5.2 임시저장 중이 아닌 기관 공용 코드 쿠폰의 등록은 409 COUPON_NOT_DRAFT 다", async () => {
    coupons = (query) => ({
      data: argsOf(query, "update") ? null : { ended_at: null },
      error: null,
    });
    setup();
    const r = await patch();
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("COUPON_NOT_DRAFT");
  });

  test("CPN-05#5.6 기관별 한도가 총 발행 수량보다 크면 400 VALIDATION_FAILED 이고 쓰지 않는다", async () => {
    const admin = setup();
    const r = await patch({
      ...ORG,
      org_codes: [{ tenant_id: TENANT, code: "school-a", max_redemptions: 11 }],
    });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(admin.queries.map((q) => q.table)).not.toContain("coupons");
  });

  test("CPN-05#5.6 DB 가 기관 목록을 거절하면 422 COUPON_CHECK_FAILED 다", async () => {
    coupons = () => ({
      data: null,
      error: { code: "23514", message: "coupon_org_codes_invalid" },
    });
    setup();
    const r = await patch();
    expect(r.status).toBe(422);
    expect(problemCode(r.body)).toBe("COUPON_CHECK_FAILED");
  });

  test("CPN-05#5.2 다른 쿠폰이 가진 코드를 쓰면 409 COUPON_DUPLICATE 다", async () => {
    coupons = () => ({
      data: null,
      error: { code: "23505", message: "coupon_code_taken" },
    });
    setup();
    const r = await patch();
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("COUPON_DUPLICATE");
  });
});
