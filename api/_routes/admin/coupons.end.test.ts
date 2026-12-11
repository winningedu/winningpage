// POST /api/admin/coupons/:id/end 계약 검증. 종료하기(CPN-01#14).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createAdminFake,
  problemCode,
  type Respond,
} from "../../_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  user: null as unknown,
}));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("../../_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: () => kit.user,
}));

import { app } from "../app.js";

const handler = { app, path: "/api/admin/coupons/:id/end" };

const ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";

const OPEN = { id: ID, is_active: true, is_draft: false, ended_at: null };
const ENDED = {
  ...OPEN,
  is_active: false,
  ended_at: "2026-12-01T00:00:00.000Z",
};

let coupons: Respond;

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "coupons", level }] : [],
    tables: { coupons: (query) => coupons(query) },
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const isUpdate = (query: Parameters<Respond>[0]) =>
  argsOf(query, "update") !== undefined;

const end = (query: Record<string, string> = { id: ID }) =>
  callRoute(handler, { method: "POST", query });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T03:00:00Z"));
  coupons = () => ({ data: ENDED, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /api/admin/coupons/:id/end", () => {
  test("아직 끝나지 않은 등록 쿠폰에 종료 시각을 적고 사용을 끈 뒤 그 행을 돌려준다", async () => {
    const admin = setup();
    const r = await end();
    expect(r.status).toBe(200);
    expect(r.body).toEqual(ENDED);
    const query = admin.queries.find(
      (q) => q.table === "coupons" && isUpdate(q),
    );
    if (!query) throw new Error("update 없음");
    expect(argsOf(query, "update")).toEqual([
      { ended_at: "2026-12-11T03:00:00.000Z", is_active: false },
    ]);
    // 조건부 갱신이라 두 번 눌러도 처음 종료 시각이 남는다.
    expect(query.calls).toEqual(
      expect.arrayContaining([
        { method: "eq", args: ["id", ID] },
        { method: "eq", args: ["is_draft", false] },
        { method: "is", args: ["ended_at", null] },
      ]),
    );
  });

  test("이미 종료한 쿠폰은 다시 쓰지 않고 그대로 돌려준다", async () => {
    coupons = (query) => ({
      data: isUpdate(query) ? null : ENDED,
      error: null,
    });
    setup();
    const r = await end();
    expect(r.status).toBe(200);
    expect(r.body).toEqual(ENDED);
  });

  test("임시저장 쿠폰은 409 COUPON_DRAFT 다", async () => {
    coupons = (query) => ({
      data: isUpdate(query)
        ? null
        : { ...OPEN, is_draft: true, is_active: false },
      error: null,
    });
    setup();
    const r = await end();
    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("COUPON_DRAFT");
  });

  test("없는 쿠폰은 404 NOT_FOUND 다", async () => {
    coupons = () => ({ data: null, error: null });
    setup();
    const r = await end();
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
  });

  test("view 권한으로는 403 FORBIDDEN 이고 쓰지 않는다", async () => {
    const admin = setup("view");
    const r = await end();
    expect(r.status).toBe(403);
    expect(admin.queries.map((q) => q.table)).not.toContain("coupons");
  });
});
