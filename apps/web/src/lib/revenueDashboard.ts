// 매출 총괄 대시보드 집계 (QA 274, 파일18 「위닝에듀 정산관리」 기준).
//
// 화면(RevenueAdmin)에서 떼어낸 이유는 하나다 — 이 계산이 틀리면 **틀린 줄
// 모른다.** 합계·비율은 그럴듯한 숫자가 나오므로 눈으로는 검증이 안 되고,
// 브라우저를 띄워야만 확인할 수 있으면 아무도 확인하지 않는다.
//
// 원천은 admin_revenue_items 뷰(할인 안분은 뷰가 끝낸다)와 환불 처리 대장이다.
// 기간별 요약 카드의 환불은 대장에 올라간 날로 센 금액이다(REV-01#6.7).

import { addDaysYmd, ymdIn } from "@winning/core/time/day.js";
import type { RevenueRefund } from "@winning/shared/revenue/refunds.js";
import type { RevenueSalesAdjustments } from "@winning/shared/revenue/sales-adjustments.js";

export interface RevenueRowLike {
  order_id: string;
  paid_at: string | null;
  item_name: string | null;
  list_amount: number | null;
  discount_amount: number | null;
  paid_amount: number | null;
  refunded_amount: number | null;
  net_amount: number | null;
}

export interface RevenueKpi {
  key: string;
  label: string;
  value: number;
  sub: string;
  tone: "primary" | "warning" | "info" | "danger" | "success";
  /** 전기 대비 증감. 전기를 받지 못했으면 없다. */
  change?: string;
}

export interface RevenuePeriodData {
  rows: RevenueRowLike[];
  refunds: RevenueRefund[];
}

export interface DailyTrendPoint {
  ymd: string;
  paid: number;
  refund: number;
}

export interface ProgramShare {
  name: string;
  amount: number;
  pct: number;
}

export interface OverviewCard {
  key: "sales" | "refund" | "net";
  label: string;
  week: number;
  month: number;
  year: number;
}

export interface SummaryRow {
  label: string;
  count: number;
  amount: number;
}

const num = (value: number | null | undefined) => Number(value ?? 0);
const sum = (rows: RevenueRowLike[], pick: (row: RevenueRowLike) => number) =>
  rows.reduce((total, row) => total + pick(row), 0);

/** 0으로 나누기를 피한 백분율. 분모가 0이면 0%다("무한대"보다 낫다). */
export function percent(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

/** 건수는 상품 줄이 아니라 주문마다 한 번만 센다(REV-01#13.7). */
export function countOrders(rows: Pick<RevenueRowLike, "order_id">[]): number {
  return new Set(rows.map((row) => row.order_id)).size;
}

const totalRefundAmount = (refunds: RevenueRefund[]) =>
  refunds.reduce((total, refund) => total + refund.refund_amount, 0);

/** 돈이 실제로 나간 환불(환불 처리 대장의 처리완료). 카드, 차트, 전체 요약, 집계 요약이 같은 기준으로 쓴다(REV-01#6.8). */
const completedRefunds = (refunds: RevenueRefund[]) =>
  refunds.filter((refund) => refund.status === "completed");

/** 전기 대비 부호와 %. 전기 값이 0이면 비율이 없어 "-" 다. */
function changeFrom(value: number, previous: number): string {
  if (!previous) return "-";
  const rate = percent(value - previous, Math.abs(previous));
  return rate > 0 ? `+${rate}%` : `${rate}%`;
}

/** 상단 KPI 6칸(REV-01#6). 카드 이름은 Figma, 금액의 뜻은 파일23을 따르고 부연 문구는 파일18 그대로다. */
export function buildRevenueKpis(
  rows: RevenueRowLike[],
  refunds: RevenueRefund[],
  previous?: RevenuePeriodData,
): RevenueKpi[] {
  const kpis = periodKpis(rows, refunds);
  if (!previous) return kpis;
  const before = periodKpis(previous.rows, previous.refunds);
  return kpis.map((kpi, index) => ({
    ...kpi,
    change: changeFrom(kpi.value, before[index]?.value ?? 0),
  }));
}

function periodKpis(
  rows: RevenueRowLike[],
  refunds: RevenueRefund[],
): RevenueKpi[] {
  const completed = completedRefunds(refunds);
  const waiting = refunds.filter((refund) => refund.status === "cash_pending");
  const totalSales = sum(rows, (row) => num(row.list_amount));
  const totalDiscount = sum(rows, (row) => num(row.discount_amount));
  const totalPaid = sum(rows, (row) => num(row.paid_amount));
  const totalRefund = totalRefundAmount(completed);

  return [
    {
      key: "sales",
      label: "선택기간 정상가",
      value: totalSales,
      sub: `${countOrders(rows).toLocaleString()}건 결제`,
      tone: "primary",
    },
    {
      key: "discount",
      label: "선택기간 할인금액",
      value: totalDiscount,
      sub: `판매금액 대비 ${percent(totalDiscount, totalSales)}%`,
      tone: "warning",
    },
    {
      key: "paid",
      label: "선택기간 매출",
      value: totalPaid,
      sub: "감면 반영 후 금액",
      tone: "info",
    },
    {
      key: "refund",
      label: "선택기간 환불(환불 완료)",
      value: totalRefund,
      sub: `${countOrders(completed).toLocaleString()}건 환불 처리`,
      tone: "danger",
    },
    {
      key: "refundPending",
      label: "선택기간 환불예정(환불 대기)",
      value: totalRefundAmount(waiting),
      sub: `${countOrders(waiting).toLocaleString()}건 환불 대기`,
      tone: "warning",
    },
    {
      key: "net",
      label: "선택기간 순매출",
      value: totalPaid - totalRefund,
      sub: `환불율 ${percent(totalRefund, totalPaid)}%`,
      tone: "success",
    },
  ];
}

/**
 * 일별 실납부·환불 추이(REV-01#7). 실납부는 결제일로, 환불은 환불 처리 대장에 올라간 날로 센다(REV-01#6.8).
 * 날짜는 넘겨받은 시간대(보는 사람의 브라우저 시간대)
 * 기준이다 — UTC 로 자르면 한국에서는 매일 09:00 이전 결제가 전날로 밀린다.
 */
export function buildDailyTrend(
  rows: RevenueRowLike[],
  refunds: RevenueRefund[],
  timeZone: string,
): DailyTrendPoint[] {
  const byDay = new Map<string, DailyTrendPoint>();
  const pointOf = (ymd: string) => {
    const point = byDay.get(ymd) ?? { ymd, paid: 0, refund: 0 };
    byDay.set(ymd, point);
    return point;
  };

  for (const row of rows) {
    if (!row.paid_at) continue;
    pointOf(ymdIn(row.paid_at, timeZone)).paid += num(row.paid_amount);
  }
  for (const refund of completedRefunds(refunds)) {
    pointOf(ymdIn(refund.processed_at, timeZone)).refund +=
      refund.refund_amount;
  }

  return [...byDay.values()].sort((a, b) => a.ymd.localeCompare(b.ymd));
}

/** 프로그램별 실납부 비중. 금액 큰 순. */
export function buildProgramShare(rows: RevenueRowLike[]): ProgramShare[] {
  const byProgram = new Map<string, number>();

  for (const row of rows) {
    const name = (row.item_name || "").trim() || "(이름 없음)";
    byProgram.set(name, (byProgram.get(name) ?? 0) + num(row.paid_amount));
  }

  const total = [...byProgram.values()].reduce((a, b) => a + b, 0);

  return [...byProgram.entries()]
    .map(([name, amount]) => ({ name, amount, pct: percent(amount, total) }))
    .sort((a, b) => b.amount - a.amount);
}

/** 달력 날짜 기준 그 주 월요일의 YYYY-MM-DD. 주 시작은 월요일로 본다. */
function weekStartYmdOf(todayYmd: string): string {
  const [y = 0, m = 0, d = 0] = todayYmd.split("-").map(Number);
  // getUTCDay 는 0=일요일. 월요일을 0 으로 옮긴다(달력 날짜 계산이라 시간대와 무관하다).
  const offset = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDaysYmd(todayYmd, -offset);
}

/**
 * 전체 요약(REV-01#4). 매출(실납부), 환불 완료 금액, 순매출 카드 셋에 주간(이번 주 월요일부터),
 * 월간(이번 달 1일부터), 연간(올해 1월 1일부터) 금액을 함께 낸다. 셋 다 오늘을 넣는다.
 * 매출은 결제일로, 환불은 환불 처리 대장에 올라간 날로 세고 순매출은 그 둘의 차다(REV-01#6.8).
 * 날짜는 넘겨받은 시간대(보는 사람의 브라우저 시간대)로 자른다.
 */
export function buildOverview(
  rows: RevenueRowLike[],
  refunds: RevenueRefund[],
  todayYmd: string,
  timeZone: string,
): OverviewCard[] {
  const starts = {
    week: weekStartYmdOf(todayYmd),
    month: `${todayYmd.slice(0, 7)}-01`,
    year: `${todayYmd.slice(0, 4)}-01-01`,
  };
  const days = rows.flatMap((row) =>
    row.paid_at ? [{ row, ymd: ymdIn(row.paid_at, timeZone) }] : [],
  );
  const refundDays = completedRefunds(refunds).map((refund) => ({
    amount: refund.refund_amount,
    ymd: ymdIn(refund.processed_at, timeZone),
  }));
  const inRange = (ymd: string, from: string) => ymd >= from && ymd <= todayYmd;
  const sales = (from: string) =>
    days
      .filter(({ ymd }) => inRange(ymd, from))
      .reduce((total, { row }) => total + num(row.paid_amount), 0);
  const refunded = (from: string) =>
    refundDays
      .filter(({ ymd }) => inRange(ymd, from))
      .reduce((total, { amount }) => total + amount, 0);
  const card = (
    key: OverviewCard["key"],
    label: string,
    amountFrom: (from: string) => number,
  ): OverviewCard => ({
    key,
    label,
    week: amountFrom(starts.week),
    month: amountFrom(starts.month),
    year: amountFrom(starts.year),
  });

  return [
    card("sales", "주간 / 월간 / 연간 매출", sales),
    card("refund", "주간 / 월간 / 연간 환불 완료 금액", refunded),
    card(
      "net",
      "주간 / 월간 / 연간 순매출",
      (from) => sales(from) - refunded(from),
    ),
  ];
}

/**
 * 항목별 집계 요약(REV-01#10). 총 매출, 감면 적용은 매출 줄에서, 환불 처리는 환불 처리 대장의 처리완료에서 센다(REV-01#6.8).
 * 매출조정과 매출취소는 그 기간의 조정 장부와 취소 명단(salesAdjust)이 있을 때만
 * 더한다(REV-05#6). 읽지 못했으면 두 줄을 빼고, 없는 숫자를 0으로 지어내지 않는다.
 * 매출조정 금액은 조정 후 실납부금액에서 조정 전을 뺀 차액의 합이고, 매출취소는
 * 명단에 올라간 건수와 결제 금액이다. 두 줄 모두 다른 줄의 합계를 바꾸지 않는다.
 */
export function buildSummaryRows(
  rows: RevenueRowLike[],
  refunds: RevenueRefund[],
  salesAdjust?: RevenueSalesAdjustments,
): SummaryRow[] {
  const discounted = rows.filter((row) => num(row.discount_amount) > 0);
  const refunded = completedRefunds(refunds);

  return [
    {
      label: "총 매출",
      count: countOrders(rows),
      amount: sum(rows, (row) => num(row.list_amount)),
    },
    {
      label: "감면 적용",
      count: countOrders(discounted),
      amount: sum(discounted, (row) => num(row.discount_amount)),
    },
    {
      label: "환불 처리",
      count: countOrders(refunded),
      amount: totalRefundAmount(refunded),
    },
    ...(salesAdjust === undefined
      ? []
      : [
          {
            label: "매출조정",
            count: salesAdjust.adjustments.length,
            amount: salesAdjust.adjustments.reduce(
              (total, entry) => total + (entry.after_paid - entry.before_paid),
              0,
            ),
          },
          {
            label: "매출취소",
            count: countOrders(salesAdjust.cancellations),
            amount: salesAdjust.cancellations.reduce(
              (total, entry) => total + entry.amount,
              0,
            ),
          },
        ]),
  ];
}
