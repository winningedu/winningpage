// 매출 총괄 대시보드 집계 회귀 테스트 (QA 274).
//
// 합계·비율은 틀려도 그럴듯한 숫자가 나와 눈으로 검증되지 않는다. 특히 셋을 잠근다:
//   1. 환불 카드는 환불 처리 대장의 처리완료 합이고, 순매출은 매출에서 그 금액을 뺀 값이다(REV-01#6).
//   2. 분모가 0일 때 비율은 0%다(NaN·Infinity 가 화면에 새면 안 된다).
//   3. 일별 추이는 넘겨받은 시간대 기준이다 — UTC 로 자르면 한국은 매일 09:00 이전 결제가 전날로 밀린다.

import type { RevenueRefund } from "@winning/shared/revenue/refunds.js";
import { expect, test } from "vitest";
import {
  buildDailyTrend,
  buildOverview,
  buildProgramShare,
  buildRevenueKpis,
  buildSummaryRows,
  percent,
  type RevenueRowLike,
} from "@/lib/revenueDashboard";

let orderSeq = 0;
const row = (over: Partial<RevenueRowLike> = {}): RevenueRowLike => ({
  order_id: `o-${++orderSeq}`,
  paid_at: "2026-08-20T05:00:00Z",
  item_name: "목표관리",
  list_amount: 100000,
  discount_amount: 0,
  paid_amount: 100000,
  refunded_amount: 0,
  net_amount: 100000,
  ...over,
});

const SEOUL = "Asia/Seoul";
const LOS_ANGELES = "America/Los_Angeles";

const refund = (over: Partial<RevenueRefund> = {}): RevenueRefund => ({
  order_id: "o-r",
  service_key: "goal",
  status: "completed",
  refund_amount: 1000,
  processed_at: "2026-08-20T05:00:00Z",
  ...over,
});

// REV-01#4, REV-01#6.8 전체 요약. 환불은 환불 처리 대장의 처리완료이고 대장에 올라간 날로 센다. 오늘은 2026-11-04(수)이고 주는 월요일 11-02 부터, 달은 11-01 부터, 해는 01-01 부터다.
test("REV-01#6.8: 전체 요약은 매출, 환불 완료 금액, 순매출 카드 셋에 주간, 월간, 연간 금액을 함께 낸다", () => {
  const rows = [
    // 서울 11-04 오전 1시, UTC 로는 11-03. 오늘에 든다.
    row({
      paid_at: "2026-11-03T16:00:00Z",
      paid_amount: 1000,
      refunded_amount: 100,
      net_amount: 900,
    }),
    // 서울 11-02(월) 0시 직후. 이번 주 첫날이다.
    row({
      paid_at: "2026-11-01T15:30:00Z",
      paid_amount: 2000,
      refunded_amount: 0,
      net_amount: 2000,
    }),
    // 서울 11-01(일) 23시 30분. 지난주라 주간에서 빠지고 월간에는 든다.
    row({
      paid_at: "2026-11-01T14:30:00Z",
      paid_amount: 4000,
      refunded_amount: 400,
      net_amount: 3600,
    }),
    // 서울 10-31. 월간에서 빠지고 연간에만 든다.
    row({
      paid_at: "2026-10-31T03:00:00Z",
      paid_amount: 8000,
      refunded_amount: 0,
      net_amount: 8000,
    }),
    row({
      paid_at: null,
      paid_amount: 16000,
      refunded_amount: 0,
      net_amount: 16000,
    }),
  ];

  // 서울 11-04 오전 1시에 대장에 올라간 100원, 11-01(일) 23시 30분에 올라간 400원. 행의 refunded_amount 는 쓰지 않는다.
  const refunds = [
    refund({ refund_amount: 100, processed_at: "2026-11-03T16:00:00Z" }),
    refund({ refund_amount: 400, processed_at: "2026-11-01T14:30:00Z" }),
    refund({
      refund_amount: 9000,
      status: "cash_pending",
      processed_at: "2026-11-03T16:00:00Z",
    }),
  ];

  expect(buildOverview(rows, refunds, "2026-11-04", SEOUL)).toEqual([
    {
      key: "sales",
      label: "주간 / 월간 / 연간 매출",
      week: 3000,
      month: 7000,
      year: 15000,
    },
    {
      key: "refund",
      label: "주간 / 월간 / 연간 환불 완료 금액",
      week: 100,
      month: 500,
      year: 500,
    },
    {
      key: "net",
      label: "주간 / 월간 / 연간 순매출",
      week: 2900,
      month: 6500,
      year: 14500,
    },
  ]);
});

test("전체 요약은 오늘 뒤의 결제와 올해 앞의 결제를 세지 않는다", () => {
  const rows = [
    row({ paid_at: "2025-12-31T03:00:00Z", paid_amount: 1, net_amount: 1 }),
    row({ paid_at: "2026-11-05T03:00:00Z", paid_amount: 2, net_amount: 2 }),
  ];

  const [sales] = buildOverview(rows, [], "2026-11-04", SEOUL);
  expect(sales).toMatchObject({ week: 0, month: 0, year: 0 });
});

test("REV-01#6.8: 환불은 결제한 날이 아니라 대장에 올라간 날로 센다", () => {
  // 10월 결제가 11-04 에 환불됐다. 환불은 11월 칸에 들고 순매출도 그 달에서 줄어든다.
  const rows = [
    row({ paid_at: "2026-10-05T03:00:00Z", paid_amount: 5000, net_amount: 0 }),
  ];
  const refunds = [
    refund({ refund_amount: 5000, processed_at: "2026-11-04T03:00:00Z" }),
  ];

  const [sales, refundCard, net] = buildOverview(
    rows,
    refunds,
    "2026-11-04",
    SEOUL,
  );
  expect(sales).toMatchObject({ month: 0, year: 5000 });
  expect(refundCard).toMatchObject({ week: 5000, month: 5000, year: 5000 });
  expect(net).toMatchObject({ week: -5000, month: -5000, year: 0 });
});

test("오늘이 월요일이면 주간은 오늘 하루다", () => {
  const rows = [
    row({ paid_at: "2026-11-02T03:00:00Z", paid_amount: 5, net_amount: 5 }),
    row({ paid_at: "2026-11-01T03:00:00Z", paid_amount: 7, net_amount: 7 }),
  ];

  const [sales] = buildOverview(rows, [], "2026-11-02", SEOUL);
  expect(sales).toMatchObject({ week: 5, month: 12, year: 12 });
});

// REV-01#6.7 환불은 처리 대장의 처리완료 합이다. 현금처리중과 매출 내역의 환불액은 넣지 않는다.
test("환불 카드는 환불 처리 대장의 처리완료만 합한다", () => {
  const refunds = [
    refund({ order_id: "a", refund_amount: 3000 }),
    refund({ order_id: "a", refund_amount: 2000 }),
    refund({ order_id: "b", refund_amount: 9000, status: "cash_pending" }),
  ];

  const card = buildRevenueKpis([row({ refunded_amount: 700 })], refunds).find(
    (kpi) => kpi.key === "refund",
  );

  expect(card).toMatchObject({ value: 5000, sub: "1건 환불 처리" });
});

// REV-01#6.7, #6.10 환불예정은 처리 대장의 현금처리중 합이다. 처리완료로 바뀌면 환불 카드로 옮겨 간다.
test("환불예정 카드는 환불 처리 대장의 현금처리중만 합한다", () => {
  const refunds = [
    refund({ order_id: "a", refund_amount: 3000 }),
    refund({ order_id: "b", refund_amount: 9000, status: "cash_pending" }),
  ];

  const card = buildRevenueKpis([row()], refunds).find(
    (kpi) => kpi.key === "refundPending",
  );

  expect(card).toMatchObject({
    label: "선택기간 환불예정(환불 대기)",
    value: 9000,
    sub: "1건 환불 대기",
  });
});

// REV-01#6.9 순매출은 매출에서 환불 카드의 금액을 뺀 값이다.
test("순매출은 선택기간 매출에서 환불 카드 금액을 뺀 값이다", () => {
  const rows = [
    row({ paid_amount: 100000, refunded_amount: 30000, net_amount: 70000 }),
  ];

  const net = buildRevenueKpis(rows, [refund({ refund_amount: 45000 })]).find(
    (kpi) => kpi.key === "net",
  );

  expect(net).toMatchObject({ value: 55000, sub: "환불율 45%" });
});

// REV-01#6.2~6.4, 6.7, 6.9~6.12. 매출은 환불을 빼지 않은 결제금액, 순매출은 환불을 뺀 값이다.
test("선택기간 카드는 정상가, 할인금액, 매출, 환불, 환불예정, 순매출 여섯을 그 이름으로 낸다", () => {
  const rows = [
    row({
      list_amount: 100000,
      discount_amount: 20000,
      paid_amount: 80000,
      net_amount: 80000,
    }),
    row({
      list_amount: 100000,
      discount_amount: 0,
      paid_amount: 100000,
      refunded_amount: 100000,
      net_amount: 0,
    }),
  ];

  const kpis = buildRevenueKpis(rows, [refund({ refund_amount: 100000 })]);

  expect(kpis.map((kpi) => [kpi.label, kpi.value])).toEqual([
    ["선택기간 정상가", 200000],
    ["선택기간 할인금액", 20000],
    ["선택기간 매출", 180000],
    ["선택기간 환불(환불 완료)", 100000],
    ["선택기간 환불예정(환불 대기)", 0],
    ["선택기간 순매출", 80000],
  ]);
  expect(kpis[0]?.sub).toBe("2건 결제");
  expect(kpis[3]?.sub).toBe("1건 환불 처리");
});

test("분모가 0이면 비율은 0% — NaN·Infinity 가 새지 않는다", () => {
  expect(percent(0, 0)).toBe(0);
  expect(percent(5, 0)).toBe(0);

  const kpis = buildRevenueKpis([], []);
  for (const kpi of kpis) {
    expect(kpi.sub).not.toMatch(/NaN|Infinity/);
    expect(kpi.value).toBe(0);
  }
});

test("REV-01#6.8: 일별 추이는 넘겨받은 시간대로 자른다", () => {
  // 2026-08-20T15:30Z = 서울 08-21 00:30 = 로스앤젤레스 08-20 08:30.
  const rows = [row({ paid_at: "2026-08-20T15:30:00Z", paid_amount: 1000 })];

  expect(buildDailyTrend(rows, [], SEOUL)[0]?.ymd).toBe("2026-08-21");
  expect(buildDailyTrend(rows, [], LOS_ANGELES)[0]?.ymd).toBe("2026-08-20");
});

test("REV-01#6.8: 일별 추이는 날짜순이고 실납부와 환불을 따로 쌓는다", () => {
  const trend = buildDailyTrend(
    [
      row({ paid_at: "2026-08-22T05:00:00Z", paid_amount: 300 }),
      row({ paid_at: "2026-08-20T05:00:00Z", paid_amount: 100 }),
      row({
        paid_at: "2026-08-20T06:00:00Z",
        paid_amount: 200,
        refunded_amount: 999,
      }),
    ],
    [
      refund({ refund_amount: 50, processed_at: "2026-08-20T07:00:00Z" }),
      // 현금처리중은 환불 막대에 넣지 않는다(카드의 환불과 같다).
      refund({
        refund_amount: 70,
        status: "cash_pending",
        processed_at: "2026-08-20T07:00:00Z",
      }),
    ],
    SEOUL,
  );

  expect(trend.map((point) => point.ymd)).toEqual(["2026-08-20", "2026-08-22"]);
  expect(trend[0]).toMatchObject({ paid: 300, refund: 50 });
});

test("REV-01#6.8: 환불 막대는 결제한 날이 아니라 대장에 올라간 날에 선다", () => {
  const trend = buildDailyTrend(
    [row({ paid_at: "2026-08-20T05:00:00Z", paid_amount: 300 })],
    [refund({ refund_amount: 300, processed_at: "2026-08-25T05:00:00Z" })],
    SEOUL,
  );

  expect(trend).toEqual([
    { ymd: "2026-08-20", paid: 300, refund: 0 },
    { ymd: "2026-08-25", paid: 0, refund: 300 },
  ]);
});

test("REV-06#1.8: 끝난 주문의 늦은 결제는 결제일에 세고 그 자동 취소는 대장에 올라간 날에 센다", () => {
  const trend = buildDailyTrend(
    [row({ paid_at: "2026-08-05T05:00:00Z", paid_amount: 300 })],
    [refund({ refund_amount: 300, processed_at: "2026-08-20T05:00:00Z" })],
    SEOUL,
  );
  const overview = buildOverview(
    [
      row({
        paid_at: "2026-08-05T05:00:00Z",
        paid_amount: 300,
        net_amount: 300,
      }),
    ],
    [refund({ refund_amount: 300, processed_at: "2026-08-20T05:00:00Z" })],
    "2026-08-31",
    SEOUL,
  );

  expect(trend).toEqual([
    { ymd: "2026-08-05", paid: 300, refund: 0 },
    { ymd: "2026-08-20", paid: 0, refund: 300 },
  ]);
  expect(overview.find((card) => card.key === "sales")?.month).toBe(300);
  expect(overview.find((card) => card.key === "refund")?.month).toBe(300);
});

test("REV-01#6.8: 결제일시가 없는 행은 추이에서 제외한다", () => {
  expect(buildDailyTrend([row({ paid_at: null })], [], SEOUL)).toEqual([]);
});

test("프로그램별 비중은 금액 큰 순이고 합이 100%에 수렴한다", () => {
  const share = buildProgramShare([
    row({ item_name: "목표관리", paid_amount: 300 }),
    row({ item_name: "수행평가", paid_amount: 700 }),
  ]);

  expect(share.map((entry) => entry.name)).toEqual(["수행평가", "목표관리"]);
  expect(share[0]?.pct).toBe(70);
  expect(share[1]?.pct).toBe(30);
});

test("프로그램 이름이 비면 '(이름 없음)'으로 묶는다", () => {
  const share = buildProgramShare([
    row({ item_name: null, paid_amount: 100 }),
    row({ item_name: "  ", paid_amount: 100 }),
  ]);

  expect(share).toHaveLength(1);
  expect(share[0]?.name).toBe("(이름 없음)");
  expect(share[0]?.amount).toBe(200);
});

test("REV-01#6.8: 집계 요약은 원장이 있는 3행만 내고 환불 처리는 환불 처리 대장의 처리완료다", () => {
  const rows = [
    row({ discount_amount: 5000 }),
    row({ refunded_amount: 7777 }),
    row(),
  ];

  const summary = buildSummaryRows(rows, [
    refund({ order_id: "a", refund_amount: 1000 }),
    refund({ order_id: "b", refund_amount: 9000, status: "cash_pending" }),
  ]);

  // 파일18 은 5행이지만 매출조정·매출취소는 원장 자체가 없다(수기 조정 화면은
  // 2026-08-23 삭제). 없는 숫자를 0으로 지어내지 않는다.
  expect(summary.map((entry) => entry.label)).toEqual([
    "총 매출",
    "감면 적용",
    "환불 처리",
  ]);
  expect(summary[1]).toMatchObject({ count: 1, amount: 5000 });
  expect(summary[2]).toMatchObject({ count: 1, amount: 1000 });
});

// REV-01#13.7 "건수와 결제 금액은 주문마다 한 번만 센다". 한 주문의 상품 줄 둘은 한 건이다.
test("건수는 상품 줄이 아니라 주문마다 한 번만 센다", () => {
  const rows = [
    row({ order_id: "a", discount_amount: 1000 }),
    row({ order_id: "a", discount_amount: 2000 }),
    row({ order_id: "b" }),
  ];
  const refunds = [
    refund({ order_id: "a", refund_amount: 100 }),
    refund({ order_id: "a", refund_amount: 200 }),
  ];

  expect(buildSummaryRows(rows, refunds).map((entry) => entry.count)).toEqual([
    2, 1, 1,
  ]);
  const kpis = buildRevenueKpis(rows, refunds);
  expect(kpis.find((kpi) => kpi.key === "sales")?.sub).toBe("2건 결제");
  expect(kpis.find((kpi) => kpi.key === "refund")?.sub).toBe("1건 환불 처리");
});

// REV-05#6.7 "매출취소는 정상가, 할인금액, 매출 합계의 금액을 바꾸지 않는다".
test("매출취소한 결제도 카드 매출에 남는다", () => {
  const rows = [
    row({ discount_amount: 5000, paid_amount: 95000, net_amount: 95000 }),
    {
      ...row({ discount_amount: 3000, paid_amount: 97000, net_amount: 97000 }),
      status_word: "매출취소",
    },
  ];

  const values = Object.fromEntries(
    buildRevenueKpis(rows, []).map((kpi) => [kpi.key, kpi.value]),
  );

  expect(values).toMatchObject({
    sales: 200000,
    discount: 8000,
    paid: 192000,
  });
});

// 줄은 총 매출, 감면 적용, 환불 처리, 매출조정, 매출취소이고 마지막 두 줄은 합계에서 빼지 않는 참고 줄이다(REV-05#6).
test("REV-01#10.2: 항목별 집계 요약에 매출조정과 매출취소 줄을 더하고 다른 줄의 합계는 바꾸지 않는다", () => {
  const summary = buildSummaryRows([row()], [], {
    adjustments: [
      { service_key: "goal", before_paid: 10000, after_paid: 8000 },
    ],
    cancellations: [{ order_id: "o-1", service_key: "goal", amount: 3000 }],
  });

  expect(summary.map((entry) => entry.label)).toEqual([
    "총 매출",
    "감면 적용",
    "환불 처리",
    "매출조정",
    "매출취소",
  ]);
  expect(summary.slice(0, 3)).toEqual(buildSummaryRows([row()], []));
});

test("REV-01#10.3: 매출조정 줄은 조정 건수와 조정 후에서 조정 전을 뺀 차액의 합이고 음수가 된다", () => {
  const summary = buildSummaryRows([], [], {
    adjustments: [
      { service_key: "goal", before_paid: 10000, after_paid: 8000 },
      { service_key: "diag", before_paid: 5000, after_paid: 5500 },
    ],
    cancellations: [],
  });

  expect(summary[3]).toEqual({ label: "매출조정", count: 2, amount: -1500 });
});

// 상품별 드롭다운이 거를 수 있게 매출취소는 분류마다 한 줄로 온다. 건수는 명단에 올라간 주문 수다.
test("REV-01#3.5: 명단 집계를 주면 매출조정과 매출취소 줄을 더하고 취소 건수는 주문마다 한 번 센다", () => {
  const summary = buildSummaryRows([], [], {
    adjustments: [],
    cancellations: [
      { order_id: "o-1", service_key: "goal", amount: 3000 },
      { order_id: "o-1", service_key: "diag", amount: 5000 },
      { order_id: "o-2", service_key: "diag", amount: 4000 },
    ],
  });

  expect(summary[4]).toEqual({ label: "매출취소", count: 2, amount: 12000 });
});

test("명단이 비어도 두 줄은 0건 0원으로 그린다", () => {
  const summary = buildSummaryRows([], [], {
    adjustments: [],
    cancellations: [],
  });

  expect(summary.slice(3)).toEqual([
    { label: "매출조정", count: 0, amount: 0 },
    { label: "매출취소", count: 0, amount: 0 },
  ]);
});

// REV-01#6.13, #6.14. 할인금액은 정상가에서 고객 결제금액을 뺀 값이고, 순매출은 실 납부금액에서 환불금액을 뺀 값이다.
test("선택기간 할인금액은 정상가에서 결제금액을 뺀 값이고 순매출은 매출에서 환불을 뺀 값이다", () => {
  const rows = [
    // 상품 자체 할인 10000과 쿠폰 할인 5000이 함께 든 줄.
    row({ list_amount: 100000, discount_amount: 15000, paid_amount: 85000 }),
    row({ list_amount: 50000, discount_amount: 0, paid_amount: 50000 }),
  ];

  const kpis = buildRevenueKpis(rows, [refund({ refund_amount: 30000 })]);
  const value = (key: string) =>
    kpis.find((kpi) => kpi.key === key)?.value ?? Number.NaN;

  expect(kpis.find((kpi) => kpi.key === "discount")?.label).toBe(
    "선택기간 할인금액",
  );
  expect(value("discount")).toBe(value("sales") - value("paid"));
  expect(value("net")).toBe(value("paid") - value("refund"));
  expect(value("net")).toBe(105000);
});

// U2. 증감은 전기 대비 부호와 %만이다.
const changes = (...args: Parameters<typeof buildRevenueKpis>) =>
  buildRevenueKpis(...args).map((kpi) => [kpi.key, kpi.change]);

test("카드마다 전기 대비 증감을 부호와 %로 낸다", () => {
  const current = [
    row({ list_amount: 1500, discount_amount: 100, paid_amount: 1000 }),
  ];
  const previous = [
    row({ list_amount: 1000, discount_amount: 200, paid_amount: 1000 }),
  ];

  expect(
    changes(current, [refund({ refund_amount: 125 })], {
      rows: previous,
      refunds: [refund({ refund_amount: 100 })],
    }),
  ).toEqual([
    ["sales", "+50%"],
    ["discount", "-50%"],
    ["paid", "0%"],
    ["refund", "+25%"],
    ["refundPending", "-"],
    ["net", "-2.8%"],
  ]);
});

test("전기 값이 0이면 증감은 - 다", () => {
  const kpis = changes([row()], [], { rows: [], refunds: [] });

  expect(kpis.map(([, change]) => change)).toEqual(Array(6).fill("-"));
});

test("전기 순매출이 음수면 늘어난 것은 + 다", () => {
  const net = changes([row({ paid_amount: 100 })], [], {
    rows: [],
    refunds: [refund({ refund_amount: 100 })],
  }).at(-1);

  expect(net).toEqual(["net", "+200%"]);
});

test("전기를 넘기지 않으면 증감이 없다", () => {
  expect(changes([row()], []).map(([, change]) => change)).toEqual(
    Array(6).fill(undefined),
  );
});
