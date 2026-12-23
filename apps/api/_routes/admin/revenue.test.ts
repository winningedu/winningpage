// GET /api/admin/revenue 계약 검증. 매출 뷰를 1000행씩 끝까지 읽어 { items } 로 돌려준다.

import { revenueResponseSchema } from "@winning/shared/revenue/contract.js";
import { revenueRefundsSchema } from "@winning/shared/revenue/refunds.js";
import { revenueSalesAdjustmentsSchema } from "@winning/shared/revenue/sales-adjustments.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  firstQuery,
  problemCode,
  type Query,
  queriesOn,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

// 감사 행을 실제로 적재하게 한다(vitest.setup.ts 는 기본으로 끈다).
vi.unmock("#api/_lib/accessLog/adminWrite.js");

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/revenue" };

const FROM = "2026-11-01T00:00:00.000Z";
const TO = "2026-12-01T00:00:00.000Z";

const rows = (count: number, start = 0) =>
  Array.from({ length: count }, (_, i) => ({ order_item_id: start + i }));

// maybeSingle 읽기는 행 하나(또는 null)를 돌려준다.
let pages: (query: Query) => unknown = () => [];
// 매출조정이 반영된 줄(sale_adjustments)과 기간 안의 매출취소 명단(sale_cancellations).
let adjustedItems: { order_item_id: number }[] = [];
let periodAdjustments: unknown[] = [];
let periodCancellations: unknown[] = [];
// 입금 전 가상계좌 주문의 결제대기 줄(admin_revenue_pending_items, REV-01#12).
let pendingRows: unknown[] = [];
// 결제 줄을 일일 정산이 세는 날과 마감 여부(fn_settlement_payment_days).
let paymentDays: {
  order_item_id: number;
  counted_on: string;
  closed: boolean;
}[] = [];
let settlementZone: string | null = "Asia/Seoul";

const LEDGER_ROW = {
  order_id: "o-1",
  service_key: "goal",
  status: "cash_pending",
  refund_amount: 5000,
  processed_at: "2026-11-02T03:00:00Z",
};

// created_at 을 적은 줄만 쿼리의 gte, lt 로 거른다.
function listedIn(query: Query, entries: unknown[]) {
  const from = callsOf(query, "gte")[0]?.args[1];
  const to = callsOf(query, "lt")[0]?.args[1];
  return entries.filter((entry) => {
    const at = (entry as { created_at?: string }).created_at;
    if (!at) return true;
    const time = Date.parse(at);
    return (
      (!from || time >= Date.parse(String(from))) &&
      (!to || time < Date.parse(String(to)))
    );
  });
}

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "revenue", level }] : [],
    tables: {
      admin_revenue_items: (query) => ({ data: pages(query), error: null }),
      admin_revenue_pending_items: () => ({ data: pendingRows, error: null }),
      admin_refund_ledger: () => ({ data: [LEDGER_ROW], error: null }),
      sale_adjustments: (query) => ({
        data:
          callsOf(query, "gte").length > 0
            ? listedIn(query, periodAdjustments)
            : adjustedItems,
        error: null,
      }),
      sale_cancellations: (query) => ({
        data: listedIn(query, periodCancellations),
        error: null,
      }),
      app_settings: () => ({
        data: settlementZone ? { value: settlementZone } : null,
        error: null,
      }),
    },
    rpcs: {
      fn_settlement_payment_days: () => ({ data: paymentDays, error: null }),
    },
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const get = (query: Record<string, string> = { from: FROM, to: TO }) =>
  callRoute(route, { query });

beforeEach(() => {
  pages = () => rows(2);
  adjustedItems = [];
  periodAdjustments = [];
  periodCancellations = [];
  pendingRows = [];
  paymentDays = [];
  settlementZone = "Asia/Seoul";
});

describe("권한", () => {
  test("revenue view 권한으로 읽을 수 있다", async () => {
    setup("view");
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: rows(2).map((row) => ({
        ...row,
        adjusted: false,
        payer_phone_masked: null,
        settlement_status: "정산대기",
      })),
    });
  });

  test("권한 행이 없으면 403 FORBIDDEN 이고 뷰를 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await get();
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "admin_revenue_items",
    );
  });

  test("GET 이외는 405 다", async () => {
    setup("edit");
    const r = await callRoute(route, { method: "POST" });
    expect(r.status).toBe(405);
    expect(problemCode(r.body)).toBe("METHOD_NOT_ALLOWED");
    expect(r.headers.allow).toBe("GET, HEAD");
  });
});

// 뷰가 돌려주는 모양 그대로다. order_item_id 는 bigint 라 숫자로 온다(브라우저가 문자열로 기대하던 어긋남을 계약이 잡는다).
const VIEW_ROW = {
  order_item_id: 7,
  order_id: "o-1",
  paid_at: "2026-11-02T03:00:00Z",
  payer_name: "결제자",
  payer_email: null,
  payer_phone: "010-1234-5678",
  student_name: "학생",
  service_key: "goal",
  item_name: "목표 상품",
  list_amount: 1000,
  discount_amount: 0,
  paid_amount: 1000,
  refunded_amount: 0,
  revenue_status: "normal",
  net_amount: 1000,
  method: "카드",
  card_issuer_code: "41",
  approve_no: "00000001",
  easy_pay_provider: null,
  manual_refund_available: true,
  order_refunded_amount: 0,
  has_open_request: false,
  open_refund_request_id: null,
  has_ledger_row: false,
  has_cash_pending: false,
  has_live_pass: true,
  all_passes_revoked: false,
  max_refund_amount: 1000,
  status_word: "결제 완료",
  status_partial: false,
  has_processing_manual_refund: false,
  processing_manual_refund_window_key: null,
};

describe("응답 계약", () => {
  test("뷰 행이 계약 스키마를 통과하고 no-store 로 내려간다", async () => {
    pages = () => [VIEW_ROW];
    setup();
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const { payer_phone, ...rest } = VIEW_ROW;
    expect(revenueResponseSchema.parse(r.body)).toEqual({
      items: [
        {
          ...rest,
          listed_at: VIEW_ROW.paid_at,
          adjusted: false,
          payer_phone_masked: "010-****-5678",
          settlement_status: "정산대기",
        },
      ],
    });
  });

  // REV-01#13.9 목록에는 서버가 가린 값만 보낸다.
  test.each([
    ["휴대폰", "01012345678", "010-****-5678"],
    ["02 지역번호", "02-1234-5678", "02-****-5678"],
    ["8자리보다 적음", "123-4567", null],
    ["번호 없음", null, null],
  ])(
    "연락처 %s 는 가려 보내고 원본은 싣지 않는다",
    async (_l, phone, masked) => {
      pages = () => [{ ...VIEW_ROW, payer_phone: phone }];
      const admin = setup();
      const r = await get();
      const [item] = (r.body as { items: Record<string, unknown>[] }).items;
      expect(item?.payer_phone_masked).toBe(masked);
      expect(item).not.toHaveProperty("payer_phone");
      expect(
        argsOf(firstQuery(admin, "admin_revenue_items"), "select"),
      ).toEqual([expect.stringContaining("payer_phone")]);
    },
  );

  test("order_item_id 가 문자열이면 계약을 통과하지 못한다", () => {
    const parsed = revenueResponseSchema.safeParse({
      items: [{ ...VIEW_ROW, order_item_id: "7" }],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("정산상태", () => {
  const statusOf = async () => {
    const r = await get();
    expect(r.status).toBe(200);
    return revenueResponseSchema
      .parse(r.body)
      .items.map((item) => [item.order_item_id, item.settlement_status]);
  };
  const day = (order_item_id: number, closed: boolean) => ({
    order_item_id,
    counted_on: "2026-11-02",
    closed,
  });

  test("REV-01#12.12: 결제를 세는 날이 마감되었으면 정산완료, 아니면 정산대기다", async () => {
    pages = () => [VIEW_ROW, { ...VIEW_ROW, order_item_id: 8 }];
    paymentDays = [day(7, true), day(8, false)];
    setup();
    expect(await statusOf()).toEqual([
      [7, "정산완료"],
      [8, "정산대기"],
    ]);
  });

  test("REV-01#12.11: 매출취소한 줄은 마감한 날이어도 매출취소이고, 모든 줄이 셋 중 하나다", async () => {
    pages = () => [
      { ...VIEW_ROW, order_item_id: 7, status_word: "매출취소" },
      { ...VIEW_ROW, order_item_id: 8 },
      { ...VIEW_ROW, order_item_id: 9, status_word: null },
    ];
    paymentDays = [day(7, true), day(8, true)];
    setup();
    expect(await statusOf()).toEqual([
      [7, "매출취소"],
      [8, "정산완료"],
      [9, "정산대기"],
    ]);
  });

  test("REV-01#12.13: 환불대기와 환불완료 줄도 결제를 세는 날 하나로 판정한다", async () => {
    pages = () => [
      { ...VIEW_ROW, order_item_id: 7, status_word: "환불완료" },
      { ...VIEW_ROW, order_item_id: 8, status_word: "환불대기" },
    ];
    paymentDays = [day(7, true), day(8, false)];
    const admin = setup();
    expect(await statusOf()).toEqual([
      [7, "정산완료"],
      [8, "정산대기"],
    ]);
    // 환불 처리일의 마감을 보려고 환불 대장을 읽지 않는다.
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "admin_refund_ledger",
    );
  });

  test("REV-01#12.8: 결제대기 줄은 세는 날이 없어 정산대기다", async () => {
    pages = () => [];
    pendingRows = [
      {
        ...VIEW_ROW,
        order_item_id: 9,
        paid_at: null,
        listed_at: "2026-11-03T09:00:00Z",
        status_word: "결제대기",
      },
    ];
    setup();
    expect(await statusOf()).toEqual([[9, "정산대기"]]);
  });

  test("REV-01#12.12: 세는 날은 저장한 정산 시간대와 조회 시작일로 SQL 함수에서 읽는다", async () => {
    settlementZone = "America/New_York";
    const admin = setup();
    await get();
    expect(admin.rpcCalls).toContainEqual({
      name: "fn_settlement_payment_days",
      args: { p_tz: "America/New_York", p_from: "2026-10-31", p_to: null },
    });
  });

  test("REV-01#12.12: 세는 날이 1000행을 넘으면 다음 페이지도 읽는다", async () => {
    pages = () => [{ ...VIEW_ROW, order_item_id: 1000 }];
    paymentDays = Array.from({ length: 1000 }, (_, i) => day(i, false));
    let reads = 0;
    kit.admin = createAdminFake({
      permissions: [{ resource_key: "revenue", level: "view" }],
      tables: {
        admin_revenue_items: (query) => ({ data: pages(query), error: null }),
        admin_revenue_pending_items: () => ({ data: [], error: null }),
        sale_adjustments: () => ({ data: [], error: null }),
        app_settings: () => ({ data: { value: "Asia/Seoul" }, error: null }),
      },
      rpcs: {
        fn_settlement_payment_days: () => {
          reads += 1;
          return {
            data: reads === 1 ? paymentDays : [day(1000, true)],
            error: null,
          };
        },
      },
    });
    expect(await statusOf()).toEqual([[1000, "정산완료"]]);
  });

  test("REV-01#12.12: 정산 시간대가 없으면 기본값을 쓰지 않고 실패한다", async () => {
    settlementZone = null;
    const admin = setup();
    const r = await get();
    expect(r.status).toBe(500);
    expect(problemCode(r.body)).toBe("SETTLEMENT_TIME_ZONE_MISSING");
    expect(admin.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_settlement_payment_days",
    );
  });
});

// REV-01#12 결제대기 줄. 입금 전 가상계좌 주문은 매출 뷰와 따로 읽어 결제 줄과 합친다.
describe("결제대기 줄", () => {
  const PENDING_ROW = {
    ...VIEW_ROW,
    order_item_id: 9,
    order_id: "o-wait",
    paid_at: null,
    listed_at: "2026-11-03T09:00:00Z",
    status_word: "결제대기",
    method: "가상계좌",
  };

  test("REV-01#12.8: 주문을 만든 시각이 기간 안인 줄만 읽는다", async () => {
    const admin = setup();
    await get();
    const query = firstQuery(admin, "admin_revenue_pending_items");
    expect(argsOf(query, "gte")).toEqual(["listed_at", FROM]);
    expect(argsOf(query, "lt")).toEqual(["listed_at", TO]);
    expect(argsOf(query, "order")).toEqual(["listed_at", { ascending: false }]);
    expect(argsOf(query, "select")?.[0]).toContain("listed_at");
  });

  test("REV-01#12.8: 결제 일시가 빈 채로 결제 줄과 listed_at 늦은 것부터 섞여 나온다", async () => {
    pages = () => [
      { ...VIEW_ROW, order_item_id: 7, paid_at: "2026-11-05T03:00:00Z" },
      { ...VIEW_ROW, order_item_id: 8, paid_at: "2026-11-02T03:00:00Z" },
    ];
    pendingRows = [PENDING_ROW];
    setup();
    const r = await get();
    const parsed = revenueResponseSchema.parse(r.body);
    expect(
      parsed.items.map((item) => [
        item.order_item_id,
        item.paid_at,
        item.listed_at,
      ]),
    ).toEqual([
      [7, "2026-11-05T03:00:00Z", "2026-11-05T03:00:00Z"],
      [9, null, "2026-11-03T09:00:00Z"],
      [8, "2026-11-02T03:00:00Z", "2026-11-02T03:00:00Z"],
    ]);
    expect(parsed.items[1]?.payer_phone_masked).toBe("010-****-5678");
  });

  test("REV-01#12.8: 결제대기 줄 조회가 실패하면 500 이다", async () => {
    kit.admin = createAdminFake({
      permissions: [{ resource_key: "revenue", level: "view" }],
      tables: {
        admin_revenue_items: () => ({ data: [], error: null }),
        admin_revenue_pending_items: () => ({
          data: null,
          error: { message: "boom" },
        }),
        sale_adjustments: () => ({ data: [], error: null }),
        app_settings: () => ({ data: { value: "Asia/Seoul" }, error: null }),
      },
    });
    const r = await get();
    expect(r.status).toBe(500);
  });
});

describe("검증", () => {
  test.each([
    ["from 없음", { to: TO }],
    ["from 이 ISO 가 아님", { from: "2026-11-01", to: TO }],
    ["to 에 오프셋", { from: FROM, to: "2026-12-01T00:00:00+09:00" }],
    ["from 과 to 가 같음", { from: FROM, to: FROM }],
    ["from 이 to 보다 늦음", { from: TO, to: FROM }],
  ])("%s 이면 400 VALIDATION_FAILED", async (_label, query) => {
    const admin = setup();
    const r = await get(query);
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "admin_revenue_items",
    );
  });
});

describe("조회", () => {
  test("기간, 정렬, 열을 계약대로 건다", async () => {
    const admin = setup();
    await get();
    const query = firstQuery(admin, "admin_revenue_items");
    expect(argsOf(query, "select")?.[0]).toBe(
      "order_item_id, order_id, paid_at, payer_name, payer_email, student_name, service_key, item_name, list_amount, discount_amount, paid_amount, refunded_amount, revenue_status, net_amount, method, card_issuer_code, approve_no, easy_pay_provider, manual_refund_available, order_refunded_amount, has_open_request, open_refund_request_id, has_ledger_row, has_cash_pending, has_live_pass, all_passes_revoked, max_refund_amount, status_word, status_partial, has_processing_manual_refund, processing_manual_refund_window_key, payer_phone",
    );
    expect(argsOf(query, "gte")).toEqual(["paid_at", FROM]);
    expect(argsOf(query, "lt")).toEqual(["paid_at", TO]);
    expect(argsOf(query, "order")).toEqual(["paid_at", { ascending: false }]);
  });

  test("꽉 찬 1000행 페이지 다음 페이지를 계속 읽고 짧은 페이지에서 멈춘다", async () => {
    pages = (query) => {
      const [offset] = argsOf(query, "range") as [number, number];
      return offset === 0
        ? rows(1000)
        : offset === 1000
          ? rows(1000, 1000)
          : rows(3, 2000);
    };
    const admin = setup();
    const r = await get();
    const ranges = admin.queries
      .filter((q) => q.table === "admin_revenue_items")
      .map((q) => callsOf(q, "range")[0]?.args);
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect((r.body as { items: unknown[] }).items).toHaveLength(2003);
  });

  test("첫 페이지가 짧으면 한 번만 읽는다", async () => {
    pages = () => rows(999);
    const admin = setup();
    await get();
    expect(
      admin.queries.filter((q) => q.table === "admin_revenue_items"),
    ).toHaveLength(1);
  });

  test("뷰 조회 오류는 500 INTERNAL_ERROR 다", async () => {
    kit.admin = createAdminFake({
      permissions: [{ resource_key: "revenue", level: "view" }],
      tables: {
        admin_revenue_items: () => ({ data: null, error: { message: "boom" } }),
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await get();
    expect(r.status).toBe(500);
    expect(problemCode(r.body)).toBe("INTERNAL_ERROR");
  });
});

// REV-01#16.3. 목록은 가린 번호만 받고, "매출 상세"를 열 때 줄 하나를 따로 받는다.
const itemRoute = { app, path: "/api/admin/revenue/items/:id" };

const getItem = (id = "7") => callRoute(itemRoute, { query: { id } });

describe("줄 하나의 전체 번호", () => {
  const contact = { order_item_id: 7, payer_phone: "010-1234-5678" };

  beforeEach(() => {
    pages = () => contact;
  });

  test("revenue view 권한이면 그 줄의 가리지 않은 번호를 준다", async () => {
    const admin = setup("view");
    const r = await getItem();
    expect(r.status).toBe(200);
    expect(r.body).toEqual(contact);
    const query = firstQuery(admin, "admin_revenue_items");
    expect(argsOf(query, "select")).toEqual(["order_item_id, payer_phone"]);
    expect(argsOf(query, "eq")).toEqual(["order_item_id", 7]);
  });

  test("열람은 마스킹 해제(unmask)로 남고 기록에 번호는 없다", async () => {
    const admin = setup("view");
    await getItem();

    await vi.waitFor(() =>
      expect(firstQuery(admin, "admin_access_logs")).toBeDefined(),
    );
    const log = argsOf(firstQuery(admin, "admin_access_logs"), "insert")?.[0];
    expect(log).toMatchObject({
      profile_id: "admin-1",
      action: "unmask",
      resource_key: "revenue",
      meta: { targetId: "7", route: "/api/admin/revenue/items/7" },
    });
    expect(JSON.stringify(log)).not.toContain("5678");
  });

  test("없는 줄은 404 NOT_FOUND 다", async () => {
    setup("view");
    pages = () => null;
    const r = await getItem("999");
    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
  });

  test("권한 행이 없으면 403 이고 번호를 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await getItem();
    expect(r.status).toBe(403);
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "admin_revenue_items",
    );
  });

  test("GET 이외는 405 다", async () => {
    setup("edit");
    const r = await callRoute(itemRoute, {
      method: "PATCH",
      query: { id: "7" },
    });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("GET, HEAD");
  });
});

// REV-01#6.7 환불, 환불예정 카드의 원천. 대장에 올라간 시각(processed_at)으로 기간을 자른다.
describe("환불 대장 합계 줄", () => {
  const getRefunds = () =>
    callRoute(
      { app, path: "/api/admin/revenue/refunds" },
      { query: { from: FROM, to: TO } },
    );

  test("대장에 올라간 시각이 기간 안인 줄을 상태와 함께 돌려준다", async () => {
    const admin = setup();
    const r = await getRefunds();
    expect(r.status).toBe(200);
    expect(revenueRefundsSchema.parse(r.body)).toEqual({ items: [LEDGER_ROW] });
    const query = firstQuery(admin, "admin_refund_ledger");
    expect(argsOf(query, "gte")).toEqual(["processed_at", FROM]);
    expect(argsOf(query, "lt")).toEqual(["processed_at", TO]);
  });

  test("권한 행이 없으면 403 이고 대장을 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await getRefunds();
    expect(r.status).toBe(403);
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "admin_refund_ledger",
    );
  });
});

// REV-01#16.5 매출조정이 반영된 건은 실납부금액 아래에 "조정 반영"을 적는다.
describe("조정 반영 표시", () => {
  test("매출조정 이력이 있는 줄만 adjusted 가 true 다", async () => {
    pages = () => [
      { ...VIEW_ROW, order_item_id: 7 },
      { ...VIEW_ROW, order_item_id: 8 },
    ];
    adjustedItems = [{ order_item_id: 8 }];
    setup();
    const r = await get();
    const items = (
      r.body as { items: { order_item_id: number; adjusted: boolean }[] }
    ).items;
    expect(items.map((item) => [item.order_item_id, item.adjusted])).toEqual([
      [7, false],
      [8, true],
    ]);
  });

  test("매출조정 이력은 sale_adjustments 의 order_item_id 로 읽는다", async () => {
    const admin = setup();
    await get();
    const query = firstQuery(admin, "sale_adjustments");
    expect(argsOf(query, "select")).toEqual(["order_item_id"]);
  });
});

// REV-01#10.2 항목별 집계 요약의 매출조정, 매출취소 줄은 기간 안에 명단에 올라간 건을 센다.
describe("GET /sales-adjustments", () => {
  const salesRoute = { app, path: "/api/admin/revenue/sales-adjustments" };
  const getSales = (query: Record<string, string> = { from: FROM, to: TO }) =>
    callRoute(salesRoute, { query });

  // 주문 줄(admin_revenue_items). o-1 은 목표 1줄, 진단 1줄이고 o-2 는 진단 1줄이다.
  const LINES = [
    {
      order_item_id: 1,
      order_id: "o-1",
      service_key: "goal",
      paid_amount: 3000,
    },
    {
      order_item_id: 2,
      order_id: "o-1",
      service_key: "diag",
      paid_amount: 7000,
    },
    {
      order_item_id: 3,
      order_id: "o-2",
      service_key: "diag",
      paid_amount: 9000,
    },
  ];

  test("REV-01#10.2: 기간 안에 명단에 올라간 조정 전후 금액과 취소 결제 금액만 돌려준다", async () => {
    pages = () => LINES;
    const adjustment = (before: number, created_at: string) => ({
      order_id: "o-2",
      order_item_id: 3,
      before_paid: before,
      after_paid: before - 100,
      created_at,
    });
    periodAdjustments = [
      adjustment(10000, FROM),
      adjustment(20000, "2026-10-31T23:59:59.000Z"),
    ];
    periodCancellations = [
      {
        order_id: "o-2",
        amount: 9000,
        created_at: "2026-11-30T23:59:59.000Z",
      },
      { order_id: "o-2", amount: 500, created_at: TO },
    ];
    setup();
    const r = await getSales();
    expect(revenueSalesAdjustmentsSchema.parse(r.body)).toEqual({
      adjustments: [
        { service_key: "diag", before_paid: 10000, after_paid: 9900 },
      ],
      cancellations: [{ order_id: "o-2", service_key: "diag", amount: 9000 }],
    });
  });

  test("REV-01#3.5: 조정은 그 줄의 상품 분류를, 취소는 주문 줄의 실납부 비율로 나눈 금액을 분류와 함께 돌려준다", async () => {
    pages = () => LINES;
    periodAdjustments = [
      {
        order_id: "o-2",
        order_item_id: 3,
        before_paid: 10000,
        after_paid: 8000,
      },
    ];
    // 10001 을 3:7 로 나누면 3000(원 미만 버림)과 나머지 7001 이다.
    periodCancellations = [
      { order_id: "o-1", amount: 10001 },
      { order_id: "o-2", amount: 9000 },
    ];
    setup();
    const r = await getSales();
    expect(r.status).toBe(200);
    expect(revenueSalesAdjustmentsSchema.parse(r.body)).toEqual({
      adjustments: [
        { service_key: "diag", before_paid: 10000, after_paid: 8000 },
      ],
      cancellations: [
        { order_id: "o-1", service_key: "goal", amount: 3000 },
        { order_id: "o-1", service_key: "diag", amount: 7001 },
        { order_id: "o-2", service_key: "diag", amount: 9000 },
      ],
    });
  });

  test("REV-01#3.5: 실납부가 0원인 주문의 취소는 나머지를 마지막 줄에 두고, 줄이 없으면 분류 없이 남긴다", async () => {
    pages = () => LINES.map((line) => ({ ...line, paid_amount: 0 }));
    periodCancellations = [
      { order_id: "o-1", amount: 500 },
      { order_id: "o-9", amount: 100 },
    ];
    setup();
    const r = await getSales();
    expect(revenueSalesAdjustmentsSchema.parse(r.body).cancellations).toEqual([
      { order_id: "o-1", service_key: "goal", amount: 0 },
      { order_id: "o-1", service_key: "diag", amount: 500 },
      { order_id: "o-9", service_key: null, amount: 100 },
    ]);
  });

  test("REV-01#3.5: 주문 줄은 조정하거나 취소한 주문만 읽고, 명단이 비면 읽지 않는다", async () => {
    const empty = setup();
    await getSales();
    expect(empty.queries.map((q) => q.table)).not.toContain(
      "admin_revenue_items",
    );

    periodAdjustments = [
      { order_id: "o-2", order_item_id: 3, before_paid: 10, after_paid: 8 },
    ];
    periodCancellations = [{ order_id: "o-1", amount: 500 }];
    const admin = setup();
    await getSales();
    const reads = queriesOn(admin, "admin_revenue_items");
    expect(reads.map((query) => argsOf(query, "in"))).toEqual([
      ["order_id", ["o-2", "o-1"]],
    ]);
  });

  test("명단에 올라간 시각(created_at)이 from 이상 to 미만인 줄만 읽는다", async () => {
    const admin = setup();
    await getSales();
    for (const table of ["sale_adjustments", "sale_cancellations"]) {
      const query = firstQuery(admin, table);
      expect(argsOf(query, "gte")).toEqual(["created_at", FROM]);
      expect(argsOf(query, "lt")).toEqual(["created_at", TO]);
    }
  });

  test("revenue 권한이 없으면 403 이고 명단을 읽지 않는다", async () => {
    const admin = setup(null);
    const r = await getSales();
    expect(r.status).toBe(403);
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "sale_cancellations",
    );
  });

  test("기간이 틀리면 400 VALIDATION_FAILED 다", async () => {
    setup();
    const r = await getSales({ from: TO, to: FROM });
    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
  });

  test("GET 이외는 405 다", async () => {
    setup("edit");
    const r = await callRoute(salesRoute, { method: "POST" });
    expect(r.status).toBe(405);
  });
});
