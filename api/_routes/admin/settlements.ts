// /api/admin/settlements 아래 일일 정산과 월별 정산(REV-06, REV-07). 관리자 앱(api/_routes/admin/app.ts)이 .route("/settlements", settlements) 로 붙인다.
// 날짜와 달은 app_settings.settlement_time_zone 에 저장한 플랫폼 시간대 하나로 자른다(소유자 결정 2026-12-07). 값이 없으면 기본값을 쓰지 않고 실패한다.
// 합계는 DB 함수 fn_settlement_days 한 곳에서 낸다. 판매금액, 감면액, 실납부금액은 매출 화면과 같은 admin_revenue_items 뷰를 결제일로,
// 환불금액은 환불 처리 대장(admin_refund_ledger 뷰)을 대장에 올라간 날로 모은다. 닫힌 날로 잡히는 결제는 저장된 날로 센다(REV-06#1). 요청과 응답 모양은 shared/revenue/settlement.ts 를 따른다.

import {
  SETTLEMENT_MONTH_NOTE,
  SETTLEMENT_PROBLEM_CODE,
  type SettlementBadge,
  type SettlementDailyResponse,
  type SettlementDay,
  type SettlementDayTotals,
  type SettlementMonth,
  type SettlementMonthlyResponse,
  settlementCloseParams,
  settlementDailyQuery,
} from "../../../shared/revenue/settlement.js";
import { addDaysYmd, ymdIn } from "../../../src/lib/time/day.js";
import { admin } from "../../_lib/hono/admin.js";
import { adminFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";
import type { createSupabaseAdmin } from "../../_lib/supabaseAdmin.js";

type SettlementDayRow = SettlementDayTotals;

type Db = ReturnType<typeof createSupabaseAdmin>;

const SETTING_KEY = "settlement_time_zone";

const dailyView = admin({
  permission: { key: "dailySettlement" },
  unhandledMessage: "일일 정산을 불러오지 못했어요.",
  logLabel: "[admin/settlements]",
});

const dailyClose = admin({
  permission: { key: "dailySettlement", level: "edit" },
  unhandledMessage: "일일 정산을 마감하지 못했어요.",
  logLabel: "[admin/settlements]",
});

// fn_close_settlement 가 던지는 SQLSTATE. 23505 는 settlement_closings 의 날짜 기본 키 충돌(두 번째 마감), WC140 은 오늘이나 앞날이다.
const CLOSE_ERRORS: Record<string, { code: string; message: string }> = {
  "23505": {
    code: SETTLEMENT_PROBLEM_CODE.ALREADY_CLOSED,
    message: "이미 마감된 날입니다. 목록을 새로 불러와 주세요.",
  },
  WC140: {
    code: SETTLEMENT_PROBLEM_CODE.NOT_CLOSABLE,
    message: "지난 날만 마감할 수 있습니다.",
  },
};

const monthlyView = admin({
  permission: { key: "monthlySettlement" },
  unhandledMessage: "월별 정산을 불러오지 못했어요.",
  logLabel: "[admin/settlements]",
});

const AMOUNT_KEYS = [
  "sale_amount",
  "discount_amount",
  "paid_amount",
  "refund_amount",
  "net_amount",
] as const;

// 일일 정산 줄을 달로 묶어 더한다(REV-07#1). 날짜가 이미 플랫폼 시간대로 자른 달력 날짜라 앞 7자가 그 달이다.
// 줄이 없는 달은 만들지 않는다. 비고(REV-07#2)는 이번 달 전의 달 가운데 줄이 모두 마감완료인 달만 완료다.
// 줄이 하나도 없는 지난 달은 줄이 없어 여기 나오지 않고, 그 달의 날은 DB 함수가 닫힌 날로 본다(fn_settlement_days).
function sumByMonth(
  rows: SettlementDayRow[],
  currentMonth: string,
): SettlementMonth[] {
  const months = new Map<string, SettlementMonth>();
  const allClosed = new Map<string, boolean>();
  for (const row of rows) {
    const key = row.settlement_date.slice(0, 7);
    const month = months.get(key) ?? {
      settlement_month: key,
      sale_amount: 0,
      discount_amount: 0,
      paid_amount: 0,
      refund_amount: 0,
      net_amount: 0,
      note: SETTLEMENT_MONTH_NOTE.PENDING,
    };
    for (const amountKey of AMOUNT_KEYS) month[amountKey] += row[amountKey];
    months.set(key, month);
    allClosed.set(key, (allClosed.get(key) ?? true) && row.closed_at !== null);
  }
  for (const [key, month] of months) {
    if (key < currentMonth && allClosed.get(key)) {
      month.note = SETTLEMENT_MONTH_NOTE.DONE;
    }
  }
  return [...months.values()].sort((a, b) =>
    b.settlement_month.localeCompare(a.settlement_month),
  );
}

async function settlementTimeZone(db: Db): Promise<string> {
  const { data, error } = await db
    .from("app_settings")
    .select("value")
    .eq("key", SETTING_KEY)
    .maybeSingle();
  if (error) throw new Error("app_settings read failed");
  const tz = data?.value;
  if (typeof tz !== "string" || tz === "") {
    throw new ProblemError(
      500,
      "정산 시간대가 설정되지 않았어요. 운영 설정을 확인해 주세요.",
      SETTLEMENT_PROBLEM_CODE.TIME_ZONE_MISSING,
    );
  }
  return tz;
}

function dayStatus(
  row: SettlementDayRow,
  today: string,
): SettlementDay["status"] {
  if (row.closed_at) return "closed";
  return row.settlement_date >= today ? "in_progress" : "open";
}

export const settlements = adminFactory
  .createApp()
  .get(
    "/daily",
    dailyView,
    validate("query", settlementDailyQuery),
    async (c) => {
      const query = c.req.valid("query");
      const tz = await settlementTimeZone(c.var.supabaseAdmin);
      const { data, error } = await c.var.supabaseAdmin.rpc(
        "fn_settlement_days",
        { p_tz: tz, p_from: query.from ?? null, p_to: query.to ?? null },
      );
      if (error) throw new Error("settlement days read failed");
      const today = ymdIn(new Date(), tz);
      const items = ((data ?? []) as SettlementDayRow[])
        .map((row) => ({ ...row, status: dayStatus(row, today) }))
        .filter(
          (row) =>
            !query.status ||
            (query.status === "closed") === (row.status === "closed"),
        )
        .sort((a, b) => b.settlement_date.localeCompare(a.settlement_date));
      return c.json({ items } satisfies SettlementDailyResponse);
    },
  )
  .all("/daily", methodNotAllowed("GET"))
  // GET /badge: 미마감 일자 수(REV-01#2). 오늘은 아직 마감할 수 없어 세지 않는다. 함수는 항목이나 마감 기록이 있는 날만 돌려준다.
  .get("/badge", dailyView, async (c) => {
    const tz = await settlementTimeZone(c.var.supabaseAdmin);
    const yesterday = addDaysYmd(ymdIn(new Date(), tz), -1);
    const { data, error } = await c.var.supabaseAdmin.rpc(
      "fn_settlement_days",
      { p_tz: tz, p_from: null, p_to: yesterday },
    );
    if (error) throw new Error("settlement badge read failed");
    const open = ((data ?? []) as SettlementDayRow[]).filter(
      (row) => !row.closed_at,
    ).length;
    return c.json({ open } satisfies SettlementBadge);
  })
  .all("/badge", methodNotAllowed("GET"))
  // GET /monthly: 월별 정산(REV-07). 조회 조건 없이 전체 달을 최근 달부터 돌려준다(REV-07#3).
  .get("/monthly", monthlyView, async (c) => {
    const tz = await settlementTimeZone(c.var.supabaseAdmin);
    const { data, error } = await c.var.supabaseAdmin.rpc(
      "fn_settlement_days",
      { p_tz: tz, p_from: null, p_to: null },
    );
    if (error) throw new Error("settlement months read failed");
    const items = sumByMonth(
      (data ?? []) as SettlementDayRow[],
      ymdIn(new Date(), tz).slice(0, 7),
    );
    return c.json({ items } satisfies SettlementMonthlyResponse);
  })
  .all("/monthly", methodNotAllowed("GET"))
  // POST /daily/:date/close: 그 날을 마감한다(REV-06#4). 합계 계산과 기록이 한 함수 한 트랜잭션이고, 날짜 기본 키가 두 번째 마감을 막는다.
  .post(
    "/daily/:date/close",
    dailyClose,
    validate("param", settlementCloseParams),
    async (c) => {
      const { date } = c.req.valid("param");
      const tz = await settlementTimeZone(c.var.supabaseAdmin);
      const { data, error } = await c.var.supabaseAdmin.rpc(
        "fn_close_settlement",
        { p_tz: tz, p_date: date, p_admin: c.var.userId },
      );
      if (error) {
        const mapped = error.code ? CLOSE_ERRORS[error.code] : undefined;
        if (!mapped) throw new Error("settlement close failed");
        throw new ProblemError(409, mapped.message, mapped.code);
      }
      const [row] = (data ?? []) as SettlementDayRow[];
      if (!row) throw new Error("settlement close returned no row");
      return c.json({ ...row, status: "closed" } satisfies SettlementDay);
    },
  )
  .all("/daily/:date/close", methodNotAllowed("POST"));
