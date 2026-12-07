// 일일 정산과 월별 정산 API 계약(/api/admin/settlements, REV-06, REV-07). 서버(api/_routes/admin/settlements.ts)가 요청 스키마로 검증하고,
// 브라우저(일일 정산, 월별 정산 화면)가 응답 스키마로 검증한다.
// 날짜는 플랫폼 시간대(app_settings.settlement_time_zone)로 자른 달력 날짜 YYYY-MM-DD 다.

import { z } from "zod";

export type SettlementDay = z.output<typeof settlementDaySchema>;

export type SettlementDailyResponse = z.output<
  typeof settlementDailyResponseSchema
>;

const amount = z.number();

/** 일일 정산 한 줄. closed_at 이 있으면 마감완료이고 금액은 마감 때 찍어 둔 값이다. */
export const settlementDaySchema = z.object({
  settlement_date: z.iso.date(),
  sale_amount: amount,
  discount_amount: amount,
  paid_amount: amount,
  refund_amount: amount,
  net_amount: amount,
  closed_at: z.string().nullable(),
  status: z.enum(["closed", "open"]),
});

export const settlementDailyResponseSchema = z.object({
  items: z.array(settlementDaySchema),
});
