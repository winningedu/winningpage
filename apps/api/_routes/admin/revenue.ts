// /api/admin/revenue 루트 경로. 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/revenue", revenue) 로 붙인다.
// 하위 경로(/pending, /services)는 아직 라우터가 받는다.
//
// GET /api/admin/revenue?from=<ISO instant Z>&to=<ISO instant Z>
//
// GET /api/admin/revenue/refunds?from=&to= 는 환불 처리 대장에서 그 기간에 올라간 줄을 돌려준다.
//
// GET /api/admin/revenue/items/:id 는 줄 하나의 가리지 않은 결제자 번호를 돌려준다.
//
// 어드민 매출 화면이 쓰는 매출 항목을 기간(to 는 제외)으로 읽어 { items } 로 돌려준다.
// 권한: 메뉴 revenue view(admin() 가드 permission). 1000행 한도를 넘기면 매출이 조용히 줄어 보이므로 짧은 페이지가 나올 때까지 읽는다.
// 요청 검증과 응답 모양은 packages/shared/revenue/contract.ts 를 따른다.

import { ymdIn } from "@winning/core/time/day.js";
import {
  type RevenueItemContact,
  type RevenueResponse,
  type RevenueRow,
  revenueItemParams,
  revenueQuery,
} from "@winning/shared/revenue/contract.js";
import type { RevenueRefundsResponse } from "@winning/shared/revenue/refunds.js";
import type { RevenueSalesAdjustments } from "@winning/shared/revenue/sales-adjustments.js";
import { maskTeacherPhone } from "#api/_lib/accessLog/describe.js";
import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";
import { admin } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, notFound } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import { settlementTimeZone } from "#api/_lib/settlementTimeZone.js";

// 뷰가 돌려주는 행. 결제자 번호 원본은 여기까지만 있고 응답에는 가린 값을 싣는다.
interface RevenueRecord
  extends Omit<
    RevenueRow,
    "payer_phone_masked" | "adjusted" | "listed_at" | "settlement_status"
  > {
  payer_phone: string | null;
}

// 결제대기 뷰의 줄. 결제 일시는 비고 listed_at 이 주문을 만든 시각이다.
interface PendingRecord extends RevenueRecord {
  listed_at: string;
}

// 매출조정과 매출취소에 상품 분류를 붙이는 데 읽는 주문 줄(REV-01#3.5).
interface SaleLine {
  order_item_id: number;
  order_id: string;
  service_key: string | null;
  paid_amount: number | null;
}

interface AdjustmentRecord {
  order_id: string;
  order_item_id: number;
  before_paid: number;
  after_paid: number;
}

interface CancellationRecord {
  order_id: string;
  amount: number;
}

const PAGE_SIZE = SUPABASE_PAGE_ROWS;

const VIEW_COLUMNS =
  "order_item_id, order_id, paid_at, payer_name, payer_email, student_name, service_key, item_name, list_amount, discount_amount, paid_amount, refunded_amount, revenue_status, net_amount, method, card_issuer_code, approve_no, easy_pay_provider, manual_refund_available, order_refunded_amount, has_open_request, open_refund_request_id, has_ledger_row, has_cash_pending, has_live_pass, all_passes_revoked, max_refund_amount, status_word, status_partial, has_processing_manual_refund, processing_manual_refund_window_key, payer_phone";

// 결제대기 뷰도 같은 열에 listed_at 을 더해 읽는다(REV-01#12).
const PENDING_COLUMNS = `${VIEW_COLUMNS}, listed_at`;

// in() 조건은 주소에 실려 가므로 나눠서 읽는다.
const ORDER_CHUNK = 100;

// 취소 금액(주문 하나)을 줄의 실납부 비율로 나눈다. 원 미만은 버리고 나머지는 마지막 줄에 둔다.
// 줄이 없는 주문은 분류 없이 남겨 전체 합계에서 빠지지 않게 한다.
function splitCancellation(
  { order_id, amount }: CancellationRecord,
  lines: SaleLine[],
): RevenueSalesAdjustments["cancellations"] {
  if (lines.length === 0) return [{ order_id, service_key: null, amount }];
  const total = lines.reduce((sum, line) => sum + (line.paid_amount ?? 0), 0);
  let rest = amount;
  return lines.map((line, index) => {
    const share =
      index === lines.length - 1
        ? rest
        : total === 0
          ? 0
          : Math.floor((amount * (line.paid_amount ?? 0)) / total);
    rest -= share;
    return { order_id, service_key: line.service_key, amount: share };
  });
}

// 한 페이지씩 짧은 페이지가 나올 때까지 읽는다(1000행 한도에서 조용히 잘리지 않게).
async function readAll<Item>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: unknown }>,
  failure: string,
): Promise<Item[]> {
  const items: Item[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(failure);
    const rows = (data ?? []) as Item[];
    items.push(...rows);
    if (rows.length < PAGE_SIZE) return items;
  }
}

// REV-01#12.11 셋은 겹치지 않고 모든 줄을 덮는다. 결제대기 줄은 세는 날이 없어 마감 목록에 없다.
function settlementStatusOf(
  statusWord: string | null,
  closed: boolean,
): RevenueRow["settlement_status"] {
  if (statusWord === "매출취소") return "매출취소";
  return closed ? "정산완료" : "정산대기";
}

const guard = admin({
  permission: { key: "revenue" },
  unhandledMessage: "매출을 불러오지 못했어요.",
  logLabel: "[admin/revenue]",
});

// 가리지 않은 번호를 여는 길이라 접근 기록에 조회가 아니라 마스킹 해제로 남긴다(REV-01#16.3).
const contactGuard = admin({
  permission: { key: "revenue" },
  audit: { action: "unmask" },
  unhandledMessage: "매출 상세를 불러오지 못했어요.",
  logLabel: "[admin/revenue/items/id]",
});

export const revenue = adminFactory
  .createApp()
  .get("/", guard, validate("query", revenueQuery), async (c) => {
    const { from, to } = c.req.valid("query");
    const items: Omit<RevenueRow, "adjusted" | "settlement_status">[] = [];
    const mask = ({ payer_phone, ...row }: RevenueRecord) => ({
      ...row,
      payer_phone_masked: maskTeacherPhone(payer_phone ?? null),
    });

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await c.var.supabaseAdmin
        .from("admin_revenue_items")
        .select(VIEW_COLUMNS)
        .gte("paid_at", from)
        .lt("paid_at", to)
        .order("paid_at", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error("revenue items read failed");

      const page = (data ?? []) as unknown as RevenueRecord[];
      items.push(
        ...page.map((record) => ({
          ...mask(record),
          // 기간 조건(paid_at gte/lt)을 통과한 줄이라 결제 일시가 비지 않는다.
          listed_at: record.paid_at as string,
        })),
      );
      if (page.length < PAGE_SIZE) break;
    }

    // REV-01#12 입금 전 가상계좌 주문. 결제 일시는 비어 있고 주문을 만든 시각으로 기간을 자른다.
    const pending = await readAll<PendingRecord>(
      (offset, end) =>
        c.var.supabaseAdmin
          .from("admin_revenue_pending_items")
          .select(PENDING_COLUMNS)
          .gte("listed_at", from)
          .lt("listed_at", to)
          .order("listed_at", { ascending: false })
          .range(offset, end),
      "revenue pending items read failed",
    );
    items.push(
      ...pending.map((record) => ({
        ...mask(record),
        listed_at: record.listed_at,
      })),
    );
    items.sort((a, b) => Date.parse(b.listed_at) - Date.parse(a.listed_at));

    // REV-01#16.5 매출조정 이력이 있는 줄. 이력은 드물어 한 번에 다 읽는다.
    const adjusted = new Set(
      (
        await readAll<{ order_item_id: number }>(
          (from, to) =>
            c.var.supabaseAdmin
              .from("sale_adjustments")
              .select("order_item_id")
              .order("id")
              .range(from, to),
          "revenue adjusted items read failed",
        )
      ).map((row) => Number(row.order_item_id)),
    );

    // REV-01#12.12 결제를 일일 정산이 세는 날은 결제한 날보다 앞서지 않으므로 조회 시작일부터 읽는다.
    const tz = await settlementTimeZone(c.var.supabaseAdmin);
    const paymentDays = await readAll<{
      order_item_id: number;
      closed: boolean;
    }>(
      (offset, end) =>
        c.var.supabaseAdmin
          .rpc("fn_settlement_payment_days", {
            p_tz: tz,
            p_from: ymdIn(from, tz),
            // 생성 타입은 text 인자를 string 으로만 적지만 함수는 null 을 끝 없음으로 읽는다.
            p_to: null as unknown as string,
          })
          .order("order_item_id")
          .range(offset, end),
      "revenue settlement days read failed",
    );
    const closed = new Set(
      paymentDays
        .filter((day) => day.closed)
        .map((day) => Number(day.order_item_id)),
    );

    return c.json({
      items: items.map((row) => ({
        ...row,
        adjusted: adjusted.has(row.order_item_id),
        settlement_status: settlementStatusOf(
          row.status_word,
          closed.has(row.order_item_id),
        ),
      })),
    } satisfies RevenueResponse);
  })
  .all("/", methodNotAllowed("GET"))
  // REV-01#6.7: 환불, 환불예정 카드의 원천. 환불 처리 대장에 올라간 시각이 기간 안인 줄을 돌려준다.
  .get("/refunds", guard, validate("query", revenueQuery), async (c) => {
    const { from, to } = c.req.valid("query");

    const items: RevenueRefundsResponse["items"] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await c.var.supabaseAdmin
        .from("admin_refund_ledger")
        .select("order_id, service_key, status, refund_amount, processed_at")
        .gte("processed_at", from)
        .lt("processed_at", to)
        .order("processed_at")
        .order("source")
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error("revenue refunds read failed");

      const page = (data ?? []) as unknown as RevenueRefundsResponse["items"];
      items.push(...page);
      if (page.length < PAGE_SIZE) break;
    }

    return c.json({ items } satisfies RevenueRefundsResponse);
  })
  .all("/refunds", methodNotAllowed("GET"))
  // REV-01#10.2: 항목별 집계 요약의 매출조정, 매출취소 줄. 명단에 올라간 시각이 기간 안인 줄을 돌려준다(REV-05#6).
  .get(
    "/sales-adjustments",
    guard,
    validate("query", revenueQuery),
    async (c) => {
      const { from, to } = c.req.valid("query");
      const [adjustments, cancellations] = await Promise.all([
        readAll<AdjustmentRecord>(
          (start, end) =>
            c.var.supabaseAdmin
              .from("sale_adjustments")
              .select("order_id, order_item_id, before_paid, after_paid")
              .gte("created_at", from)
              .lt("created_at", to)
              .order("id")
              .range(start, end),
          "revenue sale adjustments read failed",
        ),
        readAll<CancellationRecord>(
          (start, end) =>
            c.var.supabaseAdmin
              .from("sale_cancellations")
              .select("order_id, amount")
              .gte("created_at", from)
              .lt("created_at", to)
              .order("order_id")
              .range(start, end),
          "revenue sale cancellations read failed",
        ),
      ]);
      const orderIds = [
        ...new Set(
          [...adjustments, ...cancellations].map((entry) => entry.order_id),
        ),
      ];
      const lines: SaleLine[] = [];
      for (let start = 0; start < orderIds.length; start += ORDER_CHUNK) {
        lines.push(
          ...(await readAll<SaleLine>(
            (from, to) =>
              c.var.supabaseAdmin
                .from("admin_revenue_items")
                .select("order_item_id, order_id, service_key, paid_amount")
                .in("order_id", orderIds.slice(start, start + ORDER_CHUNK))
                .order("order_item_id")
                .range(from, to),
            "revenue sale lines read failed",
          )),
        );
      }
      const keyOfLine = new Map(
        lines.map((line) => [line.order_item_id, line.service_key]),
      );
      const linesOfOrder = new Map<string, SaleLine[]>();
      for (const line of lines) {
        const group = linesOfOrder.get(line.order_id) ?? [];
        linesOfOrder.set(line.order_id, [...group, line]);
      }

      return c.json({
        adjustments: adjustments.map((entry) => ({
          service_key: keyOfLine.get(entry.order_item_id) ?? null,
          before_paid: entry.before_paid,
          after_paid: entry.after_paid,
        })),
        cancellations: cancellations.flatMap((entry) =>
          splitCancellation(entry, linesOfOrder.get(entry.order_id) ?? []),
        ),
      } satisfies RevenueSalesAdjustments);
    },
  )
  .all("/sales-adjustments", methodNotAllowed("GET"))
  // REV-01#16.3: 줄 하나의 가리지 않은 번호.
  .get(
    "/items/:id",
    contactGuard,
    validate("param", revenueItemParams),
    async (c) => {
      const { data, error } = await c.var.supabaseAdmin
        .from("admin_revenue_items")
        .select("order_item_id, payer_phone")
        .eq("order_item_id", c.req.valid("param").id)
        .maybeSingle();
      if (error) throw new Error("revenue item read failed");
      if (!data) throw notFound("매출 항목");
      return c.json({
        order_item_id: Number(data.order_item_id),
        payer_phone: data.payer_phone,
      } satisfies RevenueItemContact);
    },
  )
  .all("/items/:id", methodNotAllowed("GET"));
