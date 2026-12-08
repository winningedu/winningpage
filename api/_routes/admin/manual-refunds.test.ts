// /api/admin/manual-refunds 계약 검증. 수동처리 환불은 관리자 본인 토큰으로 DB 함수를 부르고, 카드 환불은 토스 결제취소를 거친다.
// 토스는 api/_lib/outbound.js 를 가짜로 바꿔 부른 횟수와 요청을 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  createRecorder,
  problemCode,
  type Respond,
  type Result,
} from "../../_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  user: null as unknown,
  toss: vi.fn(),
}));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("../../_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: () => kit.user,
}));

vi.mock("../../_lib/outbound.js", () => ({
  outboundFetch: (...args: unknown[]) => kit.toss(...args),
}));

import { manualRefundContextSchema } from "../../../shared/refund/manual.js";
import { app } from "../app.js";

const route = (path: string) => ({
  app,
  path: `/api/admin/manual-refunds${path}`,
});

let tables: Record<string, Respond> = {};
let rpcs: Record<string, (args: Record<string, unknown>) => Result> = {};
let userRecorder: ReturnType<typeof createRecorder>;

function setup(level: string | null = "edit") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "refundRequests", level }] : [],
    tables,
  });
  userRecorder = createRecorder({}, rpcs);
  kit.user = { rpc: userRecorder.rpc };
}

const CONTEXT = {
  available: true,
  max_refund: 90000,
  order_status: "paid",
  paid_at: "2026-12-01T03:00:00+00:00",
  list_amount: 100000,
  discount_amount: 10000,
  amount: 90000,
  payer_name: "김학부모",
  student_name: "김학생",
  payer_time_zone: "Asia/Seoul",
  time_zone_missing: false,
  today_in_payer_zone: "2026-12-08",
  paid_date_in_payer_zone: "2026-12-01",
  is_virtual_account: false,
  student_paid: false,
  refund_account_hint: null,
  has_live_pass: true,
  items: [{ order_item_id: 11, name: "성장설계", live: true, revoked: false }],
};

beforeEach(() => {
  tables = {};
  rpcs = {};
  kit.toss.mockReset();
});

describe("GET /context", () => {
  const get = (orderId = "ORD-1") =>
    callRoute(route("/context"), { query: { orderId } });

  test("관리자 토큰으로 컨텍스트 함수를 부르고 결과를 그대로 돌려준다", async () => {
    rpcs.fn_manual_refund_context = () => ({ data: CONTEXT, error: null });
    setup("view");

    const r = await get();

    expect(r.status).toBe(200);
    expect(manualRefundContextSchema.parse(r.body)).toEqual(CONTEXT);
    expect(userRecorder.rpcCalls).toEqual([
      { name: "fn_manual_refund_context", args: { p_order_id: "ORD-1" } },
    ]);
  });

  test("메뉴 권한이 없으면 403 이고 함수를 부르지 않는다", async () => {
    setup(null);
    const r = await get();
    expect(r.status).toBe(403);
    expect(userRecorder.rpcCalls).toHaveLength(0);
  });

  test("주문이 없으면 404 ORDER_NOT_FOUND 다", async () => {
    rpcs.fn_manual_refund_context = () => ({
      data: null,
      error: { code: "WC010" },
    });
    setup();
    const r = await get();
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("ORDER_NOT_FOUND");
  });

  test("orderId 가 없으면 400 이다", async () => {
    setup();
    const r = await callRoute(route("/context"));
    expect(r.status).toBe(400);
  });
});
