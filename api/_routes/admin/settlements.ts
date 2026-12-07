// /api/admin/settlements 아래 일일 정산과 월별 정산(REV-06, REV-07). 관리자 앱(api/_routes/admin/app.ts)이 .route("/settlements", settlements) 로 붙인다.
// 날짜와 달은 app_settings.settlement_time_zone 에 저장한 플랫폼 시간대 하나로 자른다(소유자 결정 2026-12-07). 값이 없으면 기본값을 쓰지 않고 실패한다.
// 합계는 DB 함수 fn_settlement_days 한 곳에서 낸다. 판매금액, 감면액, 실납부금액은 매출 화면과 같은 admin_revenue_items 뷰를 결제일로,
// 환불금액은 환불 처리 대장(admin_refund_ledger 뷰)을 처리일로 모은다(REV-06#1). 요청과 응답 모양은 shared/revenue/settlement.ts 를 따른다.

import type { Context } from "hono";
import {
  SETTLEMENT_PROBLEM_CODE,
  type SettlementDailyResponse,
  type SettlementDay,
  settlementDailyQuery,
} from "../../../shared/revenue/settlement.js";
import { ymdIn } from "../../../src/lib/time/day.js";
import { admin } from "../../_lib/hono/admin.js";
import { type AdminEnv, adminFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

interface SettlementDayRow extends Omit<SettlementDay, "status"> {}

const SETTING_KEY = "settlement_time_zone";

const dailyView = admin({
  permission: { key: "dailySettlement" },
  unhandledMessage: "일일 정산을 불러오지 못했어요.",
  logLabel: "[admin/settlements]",
});

async function settlementTimeZone(c: Context<AdminEnv>): Promise<string> {
  const { data, error } = await c.var.supabaseAdmin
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
      const tz = await settlementTimeZone(c);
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
  .all("/daily", methodNotAllowed("GET"));
