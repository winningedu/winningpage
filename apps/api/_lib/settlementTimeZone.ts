// 정산 기준 시간대. 일일 정산과 매출 화면의 정산상태가 함께 쓴다.

import { SETTLEMENT_PROBLEM_CODE } from "@winning/shared/revenue/settlement.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import type { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";

const SETTING_KEY = "settlement_time_zone";

export async function settlementTimeZone(
  db: ReturnType<typeof createSupabaseAdmin>,
): Promise<string> {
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
