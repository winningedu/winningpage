// /api/admin/sales-adjustments 아래 매출조정과 매출취소 라우트(REV-05). 관리자 앱(api/_routes/admin/app.ts)이 붙인다.
// 요청 검증과 응답 모양은 shared/sales-adjustment/contract.ts 를 따른다. DB 함수는 auth.uid() 로 권한과 처리자를 보므로 관리자 본인 토큰 클라이언트로 부른다.
// 권한: 매출조정/매출취소 화면의 메뉴 salesAdjust 를 쓰고, 쓰기는 DB 함수와 같이 edit 를 본다.

import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";
import { admin, userClient } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  SALE_TARGET_LIMIT,
  type SaleAdjustment,
  type SaleAdjustmentList,
  type SaleCancellation,
  type SaleCancellationList,
  type SaleTarget,
  type SaleTargetList,
  saleAdjustmentBody,
  saleAdjustmentSchema,
  saleCancellationBody,
  saleCancellationSchema,
  saleTargetQuery,
} from "#shared/sales-adjustment/contract.js";

interface ListedOrder {
  student: { name: string | null } | null;
}

interface AdjustmentRecord
  extends Omit<SaleAdjustmentList["items"][number], "student_name"> {
  orders: ListedOrder;
}

interface CancellationRecord
  extends Omit<
    SaleCancellationList["items"][number],
    "student_name" | "approve_no"
  > {
  orders: ListedOrder & { approve_no: string | null };
}

interface TargetRecord extends Omit<SaleTarget, "cancelled"> {
  status_word: string | null;
}

const PAGE_SIZE = SUPABASE_PAGE_ROWS;

const STUDENT = "student:profiles!orders_student_profile_id_fkey(name)";

const readGuard = admin({
  permission: { key: "salesAdjust" },
  unhandledMessage: "매출 조정 명단을 불러오지 못했어요.",
  logLabel: "[admin/sales-adjustments]",
});

const cancellationReadGuard = admin({
  permission: { key: "salesAdjust" },
  unhandledMessage: "매출 취소 명단을 불러오지 못했어요.",
  logLabel: "[admin/sales-adjustments]",
});

const editGuard = admin({
  permission: { key: "salesAdjust", level: "edit" },
  unhandledMessage: "매출 조정을 처리하지 못했어요.",
  logLabel: "[admin/sales-adjustments]",
});

const cancellationEditGuard = admin({
  permission: { key: "salesAdjust", level: "edit" },
  unhandledMessage: "매출 취소를 처리하지 못했어요.",
  logLabel: "[admin/sales-adjustments]",
});

// 함수가 던지는 SQLSTATE 와 화면에 보일 문구. 여기 없는 오류는 500 으로 둔다(내부 정보가 섞일 수 있다).
const RPC_ERRORS: Record<
  string,
  { status: number; code: string; message: string }
> = {
  "42501": {
    status: 403,
    code: "FORBIDDEN",
    message: "관리자만 처리할 수 있어요.",
  },
  WC010: {
    status: 404,
    code: "ORDER_NOT_FOUND",
    message: "주문을 찾을 수 없습니다.",
  },
  WC180: {
    status: 409,
    code: "SALE_ALREADY_CANCELLED",
    message: "이미 취소된 매출 건입니다.",
  },
  WC181: {
    status: 409,
    code: "SALE_AMOUNT_CHANGED",
    message: "그 사이 결제 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
  },
  WC183: {
    status: 409,
    code: "REFUND_REQUEST_OPEN",
    message:
      "이 주문에 진행 중인 환불 신청이 있어 연계 환불 신청을 만들 수 없습니다.",
  },
  WC184: {
    status: 409,
    code: "NOTHING_TO_REFUND",
    message: "이미 환불해 돌려줄 금액이 없습니다.",
  },
};

function throwRpcError(error: { code?: string }): never {
  const mapped = error.code ? RPC_ERRORS[error.code] : undefined;
  if (!mapped) throw new Error("sales adjustment rpc failed");
  throw new ProblemError(mapped.status, mapped.message, mapped.code);
}

// 1000행 한도에서 명단이 조용히 잘리지 않게 짧은 페이지가 나올 때까지 읽는다.
async function readAll<Item>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<Item[]> {
  const items: Item[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error("sales adjustment list read failed");
    const rows = (data ?? []) as Item[];
    items.push(...rows);
    if (rows.length < PAGE_SIZE) return items;
  }
}

export const salesAdjustments = adminFactory
  .createApp()
  // GET /targets?q=: 조정, 취소할 매출 줄을 수강자명, 주문번호, 승인번호로 찾는다(REV-05#2).
  .get("/targets", readGuard, validate("query", saleTargetQuery), async (c) => {
    // PostgREST 의 or 필터는 콤마, 괄호로 절을 구분한다. 검색어에 그 문자가 있으면 필터 문법이 깨지므로 걷어낸다.
    const q = c.req
      .valid("query")
      .q.replace(/[,()*"\\]/g, "")
      .trim();
    if (!q)
      return c.json({ items: [], truncated: false } satisfies SaleTargetList);
    // ilike 의 기본 이스케이프 문자는 백슬래시다. 위에서 백슬래시를 걷었으므로 %, _ 만 이스케이프하면 된다.
    const pattern = q.replace(/[%_]/g, "\\$&");
    const targets = () =>
      c.var.supabaseAdmin
        .from("admin_revenue_items")
        .select(
          "order_item_id, order_id, approve_no, student_name, item_name, paid_at, paid_amount, status_word",
        )
        // 조정, 취소 함수가 받는 주문 상태와 같다.
        .in("order_status", ["paid", "refunded"])
        .order("paid_at", { ascending: false })
        .order("order_item_id", { ascending: false });
    // 한도보다 한 줄 더 읽어 더 있는지 안다(#708).
    const found = await targets()
      .or(
        `student_name.ilike.%${pattern}%,order_id.ilike.%${pattern}%,approve_no.ilike.%${pattern}%`,
      )
      .limit(SALE_TARGET_LIMIT + 1);
    if (found.error) throw new Error("sales adjustment target read failed");
    const first = (found.data ?? []) as TargetRecord[];
    const truncated = first.length > SALE_TARGET_LIMIT;
    let records = first;
    if (truncated) {
      // 매출취소 금액은 그 주문 줄의 합이라 한도 경계에 걸린 주문의 줄도 빠짐없이 다시 읽는다.
      const orderIds = [
        ...new Set(first.slice(0, SALE_TARGET_LIMIT).map((r) => r.order_id)),
      ];
      const whole = await targets().in("order_id", orderIds);
      if (whole.error) throw new Error("sales adjustment target read failed");
      records = (whole.data ?? []) as TargetRecord[];
    }
    return c.json({
      items: records.map(({ status_word, ...record }) => ({
        ...record,
        // 매출 상세 뷰는 매출취소한 주문의 상태 말을 "매출취소"로 준다.
        cancelled: status_word === "매출취소",
      })),
      truncated,
    } satisfies SaleTargetList);
  })
  .all("/targets", methodNotAllowed("GET"))
  // GET /: 조정 등록 명단(REV-05#7).
  .get("/", readGuard, async (c) => {
    const records = await readAll<AdjustmentRecord>((from, to) =>
      c.var.supabaseAdmin
        .from("sale_adjustments")
        .select(
          `id, created_at, order_id, adjust_type, before_paid, after_paid, detail, processor_name, orders(${STUDENT})`,
        )
        .order("id", { ascending: false })
        .range(from, to),
    );
    return c.json({
      items: records.map(({ orders, ...record }) => ({
        ...record,
        student_name: orders.student?.name ?? null,
      })),
    } satisfies SaleAdjustmentList);
  })
  // POST /: 매출조정을 등록한다(REV-05#2.4).
  .post(
    "/",
    editGuard,
    idempotency(),
    validate("json", saleAdjustmentBody),
    async (c) => {
      const body = c.req.valid("json");
      const { data, error } = await userClient(c).rpc("fn_adjust_sale", {
        p_order_item_id: body.orderItemId,
        p_type: body.type,
        p_before_amount: body.beforeAmount,
        p_after_amount: body.afterAmount,
        p_detail: body.detail,
        ...(body.processorName ? { p_processor: body.processorName } : {}),
      });
      if (error) throwRpcError(error);
      return c.json(
        saleAdjustmentSchema.parse(data) satisfies SaleAdjustment,
        201,
      );
    },
  )
  .all("/", methodNotAllowed("GET", "POST"))
  // GET /cancellations: 매출 취소 명단(REV-05#8).
  .get("/cancellations", cancellationReadGuard, async (c) => {
    const records = await readAll<CancellationRecord>((from, to) =>
      c.var.supabaseAdmin
        .from("sale_cancellations")
        .select(
          `order_id, created_at, cancel_type, amount, detail, processor_name, orders(approve_no:raw->card->>approveNo, ${STUDENT})`,
        )
        .order("created_at", { ascending: false })
        .order("order_id", { ascending: false })
        .range(from, to),
    );
    return c.json({
      items: records.map(({ orders, ...record }) => ({
        ...record,
        student_name: orders.student?.name ?? null,
        approve_no: orders.approve_no,
      })),
    } satisfies SaleCancellationList);
  })
  // POST /cancellations: 매출취소를 등록한다(REV-05#5). PG 결제취소는 부르지 않는다.
  .post(
    "/cancellations",
    cancellationEditGuard,
    idempotency(),
    validate("json", saleCancellationBody),
    async (c) => {
      const body = c.req.valid("json");
      const { data, error } = await userClient(c).rpc("fn_cancel_sale", {
        p_order_id: body.orderId,
        p_type: body.type,
        p_detail: body.detail,
        p_refund_needed: body.refundNeeded,
        ...(body.processorName ? { p_processor: body.processorName } : {}),
      });
      if (error) throwRpcError(error);
      return c.json(
        saleCancellationSchema.parse(data) satisfies SaleCancellation,
        201,
      );
    },
  )
  .all("/cancellations", methodNotAllowed("GET", "POST"));
