// 일일 정산과 월별 정산 API 계약(/api/admin/settlements, REV-06, REV-07). 서버(apps/api/_routes/admin/settlements.ts)가 요청 스키마로 검증하고,
// 브라우저(일일 정산, 월별 정산 화면)가 응답 스키마로 검증한다.
// 날짜는 플랫폼 시간대(app_settings.settlement_time_zone)로 자른 달력 날짜 YYYY-MM-DD 다.

import { z } from "zod";

export type SettlementDay = z.output<typeof settlementDaySchema>;

/** 상태를 붙이기 전, 합계 함수(fn_settlement_days, fn_close_settlement)가 돌려주는 한 줄. */
export type SettlementDayTotals = z.output<typeof settlementDayTotalsSchema>;

export type SettlementBadge = z.output<typeof settlementBadgeSchema>;

export type SettlementMonth = z.output<typeof settlementMonthSchema>;

export type SettlementMonthlyResponse = z.output<
  typeof settlementMonthlyResponseSchema
>;

export type SettlementDailyQuery = z.input<typeof settlementDailyQuery>;

export type SettlementDailyResponse = z.output<
  typeof settlementDailyResponseSchema
>;

/** 정산 problem 응답의 도메인 code. 브라우저가 ApiError.code 로 비교한다. */
export const SETTLEMENT_PROBLEM_CODE = {
  /** app_settings.settlement_time_zone 이 없다. 기본값을 쓰지 않는다. */
  TIME_ZONE_MISSING: "SETTLEMENT_TIME_ZONE_MISSING",
  /** 이미 마감한 날이다. 마감은 되돌리지 않는다(REV-06#4). */
  ALREADY_CLOSED: "SETTLEMENT_ALREADY_CLOSED",
  /** 플랫폼 시간대의 오늘이나 앞날이라 아직 마감할 수 없다. */
  NOT_CLOSABLE: "SETTLEMENT_NOT_CLOSABLE",
} as const;

const amount = z.number();

/** 일일 정산 조회 조건(REV-06#3). 기간 양끝은 포함이고 비우면 그쪽 끝을 두지 않는다. open(미마감)은 마감되지 않은 줄 전부다(오늘 포함). */
export const settlementDailyQuery = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  status: z.enum(["closed", "open"]).optional(),
});

/** 마감 처리 경로 인자(POST /daily/:date/close). */
export const settlementCloseParams = z.object({ date: z.iso.date() });

/** 일일 정산 한 줄. closed_at 이 있으면 마감완료이고 금액은 마감 때 찍어 둔 값이다. */
export const settlementDaySchema = z.object({
  settlement_date: z.iso.date(),
  sale_amount: amount,
  discount_amount: amount,
  paid_amount: amount,
  refund_amount: amount,
  net_amount: amount,
  closed_at: z.string().nullable(),
  /** 상태는 마감완료(closed)와 미마감(open) 둘이다(REV-06#4). */
  status: z.enum(["closed", "open"]),
  /** 마감 처리할 수 있는 줄. 플랫폼 시간대의 오늘은 하루가 끝나지 않아 미마감이어도 false 다. */
  closable: z.boolean(),
});

export const settlementDayTotalsSchema = settlementDaySchema.omit({
  status: true,
  closable: true,
});

export const settlementDailyResponseSchema = z.object({
  items: z.array(settlementDaySchema),
});

/** "일일 정산" 메뉴 배지와 대시보드 "일일정산 미마감 건"(REV-01#2, #8). 플랫폼 시간대의 어제까지 항목이 있고 마감되지 않은 날 수다. */
export const settlementBadgeSchema = z.object({ open: z.number().int() });

/** 월별 정산 비고(REV-07#2). 이번 달 전의 달 가운데 줄이 모두 마감완료인 달만 완료이고, 그 밖의 달(이번 달 포함)은 예정이다. */
export const SETTLEMENT_MONTH_NOTE = {
  DONE: "월 정산 마감 완료",
  PENDING: "월말 정산 마감 예정",
} as const;

/** 월별 정산 한 줄(REV-07#1). 그 달에 속한 일일 정산 값의 합이다. 줄이 생기는 날(REV-06#1)이 없는 달은 줄이 없다. */
export const settlementMonthSchema = z.object({
  settlement_month: z.string().regex(/^\d{4}-\d{2}$/),
  sale_amount: amount,
  discount_amount: amount,
  paid_amount: amount,
  refund_amount: amount,
  net_amount: amount,
  note: z.enum([SETTLEMENT_MONTH_NOTE.DONE, SETTLEMENT_MONTH_NOTE.PENDING]),
});

export const settlementMonthlyResponseSchema = z.object({
  items: z.array(settlementMonthSchema),
});
