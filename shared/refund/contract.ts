// 관리자 환불 신청 처리 API 계약(/api/admin/refund-requests). 서버(api/_routes/admin/refund-requests.ts)가 이 모양으로 받고 돌려주고,
// 브라우저(src/pages/admin/revenue/refundApi.ts)가 같은 스키마로 보내고 검증한다.
// 상태 값은 refund_requests.status CHECK(supabase/migrations/20261204100139_refund_admin_states.sql)와 같다.

import { z } from "zod";

export type RefundStatus = z.output<typeof refundStatusSchema>;

export type RefundTransitionAction = z.output<
  typeof refundTransitionActionSchema
>;

export type RefundTransitionBody = z.input<typeof refundTransitionBody>;

export type RefundCashCompleteBody = z.input<typeof refundCashCompleteBody>;

export type RefundDetail = z.output<typeof refundDetailSchema>;

export type RefundMemoBody = z.input<typeof refundMemoBody>;

export type RefundMemo = z.output<typeof refundMemoSchema>;

export type RefundRow = z.output<typeof refundRowSchema>;

export type RefundCashPendingList = z.output<
  typeof refundCashPendingListSchema
>;

export type RefundBadge = z.output<typeof refundBadgeSchema>;

/** processing 은 이전 화면이 쓰던 값이다. 새 흐름은 만들지 않는다. */
export const refundStatusSchema = z.enum([
  "requested",
  "reviewing",
  "approved",
  "rejected",
  "cash_pending",
  "completed",
  "processing",
]);

/** 메뉴 배지가 세는 상태(REV-01#2: 접수 또는 검토중). */
export const REFUND_BADGE_STATUSES = ["requested", "reviewing"] as const;

export const REJECT_REASON_MAX = 200;
export const TRANSFER_PROOF_MAX = 500;
/** refund_requests.admin_memo 의 CHECK(supabase/migrations 의 refund_request_memo)와 같은 상한. */
export const REFUND_MEMO_MAX = 2000;

export const refundIdParams = z.object({
  id: z.coerce.number().int().positive(),
});

export const refundTransitionActionSchema = z.enum([
  "start_review",
  "approve",
  "reject",
]);

/** 반려 사유는 비워도 된다. 비면 서버 함수가 '사유 미입력'으로 저장한다(REV-02#6). */
export const refundTransitionBody = z.object({
  action: refundTransitionActionSchema,
  reason: z.string().max(REJECT_REASON_MAX).optional(),
});

export const refundCashCompleteBody = z.object({
  transferProof: z
    .string()
    .trim()
    .min(1, { error: "송금증 또는 송금 내역을 입력해주세요." })
    .max(TRANSFER_PROOF_MAX),
});

/** 상태를 바꾼 뒤의 신청 행. 함수가 행 전체를 돌려주므로 쓰는 필드만 적고 나머지는 열어 둔다. */
export const refundRowSchema = z.looseObject({
  id: z.number(),
  status: refundStatusSchema,
});

const text = z.string().nullable();

/** 환불 신청 한 건과 그 주문의 결제 금액(환불 금액 계산 창, 환불 신청 상세). */
export const refundDetailSchema = z.object({
  id: z.number(),
  order_id: z.string(),
  order_name: text,
  amount: z.number(),
  reason: text,
  status: refundStatusSchema,
  approval_status: z.string(),
  reject_reason: text,
  created_at: z.string(),
  /** 운영팀만 보는 관리자 메모(REV-02-1#2). 관리자 서버 API 로만 읽고 저장한다. */
  admin_memo: text,
  payer_name: text,
  student_name: text,
  /** 학생 명의 계좌가 없어 학부모 명의 계좌로 받는 신청이다. 카드 환불(토스)을 막고 현금 환급으로만 처리한다. */
  account_parent_named: z.boolean(),
  /** 결제한 회원(orders.user_id)의 회원 정보 휴대폰이다. 학부모 명의 계좌 신청에서만 채우고, 송금 전에 이 번호로 통화해 계좌를 확인한다. */
  payer_phone: text,
  /** 시스템이 만든 늦은 승인 환불이라 결제수단과 상관없이 토스 취소로만 돌려준다. 토스가 취소 불가라고 답하기 전까지 현금 환급을 보이지 않는다(서버도 WC132 로 막는다). */
  card_only: z.boolean(),
  order: z
    .object({
      list_amount: z.number().nullable(),
      discount_amount: z.number().nullable(),
      amount: z.number(),
      paid_at: text,
    })
    .nullable(),
});

/** 현금 환불 완료 처리 대기 목록(REV-01-2#8). 처리일이 이른 것부터. */
export const refundCashPendingListSchema = z.object({
  items: z.array(
    z.object({
      id: z.number(),
      /** request 는 온라인 신청(/refund-requests/:id/cash-complete), manual 은 수동처리(/manual-refunds/:id/cash-complete)다. 두 원천의 id 는 겹칠 수 있다. */
      source: z.enum(["request", "manual"]),
      student_name: text,
      program_name: text,
      refund_amount: z.number(),
      processed_at: text,
      /** 학부모 명의 계좌로 받는 건이다. 원천 테이블의 account_parent_named 다. */
      account_parent_named: z.boolean(),
    }),
  ),
});

/** 관리자 메모 저장(REV-02-1#2). 덮어쓰고 이력은 두지 않는다. 빈 글은 서버가 비운다. */
export const refundMemoBody = z.object({
  memo: z.string().max(REFUND_MEMO_MAX),
});

export const refundMemoSchema = z.object({
  id: z.number(),
  admin_memo: z.string().nullable(),
});

export const refundBadgeSchema = z.object({
  open: z.number(),
});
