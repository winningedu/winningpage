// GET /api/admin/members/:id/refunds 계약 검증(REV-02#9). 회원이 신청자로 또는 이용 학생으로 걸린 환불 신청.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createSectionAdmin,
  type SectionDb,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";
import {
  MEMBER_ID,
  OTHER_ID,
  seedMembersDb,
} from "#api/_lib/members/membersTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  db: null as unknown as SectionDb,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createSectionAdmin(kit.state, kit.db),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/members/:id/refunds" };

const get = (id: string) => callRoute(route, { query: { id } });

const TABLES = {
  profiles: [{ id: MEMBER_ID, member_type: "parent" }],
  refund_requests: [
    {
      id: 1,
      order_id: "o-1",
      amount: 8000,
      reason: "단순 변심",
      status: "requested",
      created_at: "2026-03-01T00:00:00Z",
      completed_at: null,
      user_id: MEMBER_ID,
    },
    {
      id: 2,
      order_id: "o-2",
      amount: 5000,
      reason: "중복 결제",
      status: "completed",
      created_at: "2026-05-01T00:00:00Z",
      completed_at: "2026-05-02T00:00:00Z",
      student_profile_id: MEMBER_ID,
    },
  ],
};

beforeEach(() => {
  kit.state = createKitState();
  kit.db = seedMembersDb(kit.state, "view", TABLES);
});

describe("GET /api/admin/members/:id/refunds", () => {
  test("신청자 축과 학생 축을 OR 로 걸어 신청일 최신순으로 환불 신청 목록과 같은 칸을 돌려준다", async () => {
    const r = await get(MEMBER_ID);

    expect(r.status).toBe(200);
    const items = (r.body as { items: Record<string, unknown>[] }).items;
    expect(items.map((x) => x.id)).toEqual([2, 1]);
    expect(items[0]).toMatchObject({
      id: 2,
      order_id: "o-2",
      amount: 5000,
      reason: "중복 결제",
      status: "completed",
      created_at: "2026-05-01T00:00:00Z",
      completed_at: "2026-05-02T00:00:00Z",
    });
    const read = kit.db.calls.find((c) => c.table === "refund_requests");
    expect(read?.or).toBe(
      `user_id.eq.${MEMBER_ID},student_profile_id.eq.${MEMBER_ID}`,
    );
    expect(read?.orders).toEqual([["created_at", false]]);
  });

  test("필터 문자열을 깨는 id 는 400 이고 주문을 읽지 않는다", async () => {
    // 루트 앱은 "%" 가 든 경로를 라우트 전에 404 로 막으므로, 쉼표와 점은 인코딩하지 않은 그대로 보낸다.
    const r = await callRoute({
      app,
      path: "/api/admin/members/x,user_id.neq.0/refunds",
    });

    expect(r.status).toBe(400);
    expect(kit.db.calls.some((c) => c.table === "refund_requests")).toBe(false);
  });

  test("members 권한이 없으면 403 이고 읽지 않는다", async () => {
    kit.db = seedMembersDb(kit.state, "none", TABLES);

    expect((await get(MEMBER_ID)).status).toBe(403);
    expect(kit.db.calls.some((c) => c.table === "refund_requests")).toBe(false);
  });

  test("없는 회원은 목록 읽기를 함께 시작해도 404 NOT_FOUND 이고 목록을 싣지 않는다", async () => {
    const r = await get(OTHER_ID);

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(r.body).not.toHaveProperty("items");
  });

  test("uuid 가 아닌 id 는 400 이고 읽지 않는다", async () => {
    const r = await get("x");

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(kit.db.calls.some((c) => c.table === "refund_requests")).toBe(false);
  });

  test("읽기 오류는 500 INTERNAL_ERROR", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.db.errors.push({
      table: "refund_requests",
      op: "select",
      error: { code: "42501" },
    });

    const r = await get(MEMBER_ID);

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "INTERNAL_ERROR" });
  });
});
