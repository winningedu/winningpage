// 자동 취소 실패 신청의 환급 기한과 지연배상금 셈(REV-02#1.17, REV-02#1.18).
// 날짜는 모두 달력 날짜(YYYY-MM-DD)다. 결제한 날과 환급한 날은 호출자가 결제한 사람의 시간대로 잘라 넘긴다.
// 지연배상금은 환불이 아니라 회사가 따로 보내는 돈이라 환불 금액, 최대 환불 금액, 일일 정산에 넣지 않는다.

import { withdrawalRefundDueDate } from "#api/_lib/refund/dueDate.js";

export type LateCompensationRoute = "account" | "card";

export interface LateCompensation {
  route: LateCompensationRoute;
  /** 환급 기한. 결제한 날부터 3영업일째 날이다. */
  dueOn: string;
  /** 카드와 간편결제 건에서 결제한 사람이 대금을 냈다고 알려 준 날. 아직 모르면 null 이다. */
  cardPaidOn: string | null;
  lateDays: number;
  amount: number;
}

interface LateCompensationInput {
  method: string | null;
  paidOn: string;
  cardPaidOn: string | null;
  /** 환급한 날. 아직 환급 전이면 오늘이다. */
  endOn: string;
  /** 환불 금액(결제 전액). */
  amount: number;
}

// 연 100분의 15를 365일로 일할한다(시행령 제21조의3).
const RATE_PERCENT = 15;
const DAYS_IN_YEAR = 365;

/** 계좌이체와 가상계좌는 기한을 넘기면, 카드와 간편결제는 대금을 낸 날부터 센다. 그 밖의 수단은 null 이다. */
export function lateCompensationRoute(
  method: string | null,
): LateCompensationRoute | null {
  if (method === "계좌이체" || method === "가상계좌") return "account";
  if (method === "카드" || method === "간편결제") return "card";
  return null;
}

function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round(
    (Date.parse(toYmd) - Date.parse(fromYmd)) / (24 * 60 * 60 * 1000),
  );
}

export function lateCompensationFor(
  input: LateCompensationInput,
): LateCompensation | null {
  const route = lateCompensationRoute(input.method);
  if (!route) return null;
  const dueOn = withdrawalRefundDueDate(input.paidOn);
  const cardPaidOn = route === "card" ? input.cardPaidOn : null;
  // 기한 다음 날부터 환급한 날까지(둘 다 센다)는 환급한 날에서 기한을 뺀 일수다.
  // 카드는 대금을 낸 날부터 환급한 날까지(둘 다 센다)라 하루를 더한다.
  let lateDays = 0;
  if (route === "account") lateDays = daysBetween(dueOn, input.endOn);
  else if (cardPaidOn) lateDays = daysBetween(cardPaidOn, input.endOn) + 1;
  lateDays = Math.max(0, lateDays);
  // 원 미만은 올려 회원에게 유리하게 한다. 정수로만 나눠 부동소수 오차를 피한다.
  const unit = 100 * DAYS_IN_YEAR;
  const amount = Math.floor(
    (input.amount * RATE_PERCENT * lateDays + unit - 1) / unit,
  );
  return { route, dueOn, cardPaidOn, lateDays, amount };
}
