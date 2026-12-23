// 매출 표의 결제수단과 승인번호 표기(REV-01#14). 뷰가 토스 결제 응답에서 뽑은 값을 사람이 읽는 글로 바꾼다.

import { cardIssuerName } from "@/lib/paymentReceiptFormat";
import type { RevenueRow } from "@/pages/admin/revenue/api";

type PaymentFields = Pick<
  RevenueRow,
  "method" | "card_issuer_code" | "approve_no" | "easy_pay_provider"
>;

/** 카드는 "신한카드"처럼 카드사 이름, 간편결제는 제공사, 그 밖은 토스 결제수단 이름이다. */
export function paymentMethodLabel(row: PaymentFields): string {
  if (row.easy_pay_provider) return row.easy_pay_provider;
  if (row.method === "카드") {
    const issuer = cardIssuerName(row.card_issuer_code);
    return issuer ? `${issuer}카드` : "카드";
  }
  return row.method || "-";
}

/** PG 승인번호. 계좌이체처럼 승인번호가 없는 결제는 "-" 다. */
export function approvalLabel(row: PaymentFields): string {
  if (row.method === "계좌이체") return "-";
  return row.approve_no?.trim() || "-";
}
