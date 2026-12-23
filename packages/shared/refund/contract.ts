// 관리자 환불 신청 처리 API 계약(/api/admin/refund-requests). 서버(apps/api/_routes/admin/refund-requests.ts)가 이 모양으로 받고 돌려주고,
// 브라우저(apps/web/src/pages/admin/revenue/refundApi.ts)가 같은 스키마로 보내고 검증한다.
// 상태 값은 refund_requests.status CHECK(supabase/migrations/20261204100139_refund_admin_states.sql)와 같다.

import { z } from "zod";
import {
  refundAccountSchema,
  refundAmountFields,
} from "#shared/payment/complete-refund.js";

export type RefundStatus = z.output<typeof refundStatusSchema>;

export type RefundTransitionAction = z.output<
  typeof refundTransitionActionSchema
>;

export type RefundTransitionBody = z.input<typeof refundTransitionBody>;

export type RefundCashCompleteBody = z.input<typeof refundCashCompleteBody>;

export type RefundLedgerCorrectBody = z.input<typeof refundLedgerCorrectBody>;

export type RefundLedgerCorrection = z.output<
  typeof refundLedgerCorrectionSchema
>;

export type RefundCashBody = z.input<typeof refundCashBody>;

/** 카드 환불과 현금 환급이 같이 보내는 조정 금액과 사유다. */
export type RefundAmountInput = Pick<RefundCashBody, "amount" | "adjustReason">;

export type RefundDetail = z.output<typeof refundDetailSchema>;

export type RefundMemoBody = z.input<typeof refundMemoBody>;

export type RefundMemo = z.output<typeof refundMemoSchema>;

export type RefundRow = z.output<typeof refundRowSchema>;

export type RefundCashPendingList = z.output<
  typeof refundCashPendingListSchema
>;

export type RefundCashAccount = z.output<typeof refundCashAccountSchema>;

export type RefundCashExport = z.output<typeof refundCashExportSchema>;

export type RefundBadge = z.output<typeof refundBadgeSchema>;

export type RefundCounts = z.output<typeof refundCountsSchema>;

export type RefundCardPaidOnBody = z.input<typeof refundCardPaidOnBody>;

export type RefundLateCompensationBody = z.input<
  typeof refundLateCompensationBody
>;

export type RefundLateCompensation = z.output<
  typeof refundLateCompensationSchema
>;

export type RefundLateCompensationSent = z.output<
  typeof lateCompensationSentSchema
>;

export type RefundCardPaidOn = z.output<typeof refundCardPaidOnSchema>;

/** processing 은 이전 화면이 쓰던 값이다. 새 흐름은 만들지 않는다. */
/** 환불 계좌번호의 최대 글자 수. */
export const ACCOUNT_NUMBER_MAX_LENGTH = 20;

export const refundStatusSchema = z.enum([
  "requested",
  "reviewing",
  "approved",
  "rejected",
  "cash_pending",
  "completed",
  "processing",
]);

/** 메뉴 배지가 세는 상태(REV-01#2: 접수, 검토중, 승인). */
export const REFUND_BADGE_STATUSES = [
  "requested",
  "reviewing",
  "approved",
] as const;

/** 「환불 신청 내역」 "대기" 박스가 세는 상태(REV-02#3.4). 배지와 달리 현금처리중과 옛 처리중도 센다. */
export const REFUND_WAITING_STATUSES = [
  ...REFUND_BADGE_STATUSES,
  "cash_pending",
  "processing",
] as const;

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

/** 현금 환급으로 넘길 때 받는 계좌(REV-01-2#7, 꼭 받는다)와 창에서 정한 환불 금액, 조정 사유(REV-01-2#5). */
export const refundCashBody = z.object({
  ...refundAmountFields,
  account: refundAccountSchema,
});

/** 상태를 바꾼 뒤의 신청 행. 함수가 행 전체를 돌려주므로 쓰는 필드만 적고 나머지는 열어 둔다. */
export const refundRowSchema = z.looseObject({
  id: z.number(),
  status: refundStatusSchema,
});

const text = z.string().nullable();

/** 환불 신청 한 건과 그 주문의 결제 금액(환불 금액 계산 창, 환불 신청 상세). */
/** "취소 상품"의 "사용 횟수"와 "유효기간"(REV-01-2#2). 회차가 없는 이용권은 used 와 total 이 null 이다. */
export const passUsageSchema = z.object({
  used: z.number().nullable(),
  total: z.number().nullable(),
  months: z.number().nullable(),
  days: z.number().nullable(),
});

/** 카드와 간편결제 건에서 결제한 사람이 카드 대금을 낸 날(REV-02#1.18). 달력 날짜로 저장한다. */
export const refundCardPaidOnBody = z.object({ date: z.iso.date() });

export const refundCardPaidOnSchema = z.object({
  id: z.number(),
  card_bill_paid_on: z.iso.date().nullable(),
});

/** 지연배상금을 회사 계좌에서 보냈다고 남기는 기록의 받는 계좌(REV-02#1.18). 금액과 일수는 서버가 다시 센다. */
export const refundLateCompensationBody = z.object({
  bank: z.string().trim().min(1, { error: "은행을 입력해주세요." }).max(50),
  account: z
    .string()
    .trim()
    .min(1, { error: "계좌번호를 입력해주세요." })
    .max(50),
  holder: z.string().trim().min(1, { error: "예금주를 입력해주세요." }).max(50),
});

/** 보낸 기록이다. 계좌번호는 끝 네 자리만 싣는다. */
export const lateCompensationSentSchema = z.object({
  amount: z.number().int(),
  late_days: z.number().int(),
  counted_through: z.iso.date(),
  sent_at: z.iso.datetime(),
  bank: z.string(),
  account_masked: z.string(),
  holder: z.string(),
  by_name: z.string().nullable(),
});

/**
 * 자동 취소 실패 신청의 지연배상금(REV-02#1.17, REV-02#1.18). 환불 금액, 최대 환불 금액, 일일 정산에 넣지 않는다.
 * 카드와 간편결제는 대금을 낸 날을 받기 전까지 일수가 0이다.
 */
export const refundLateCompensationSchema = z.object({
  route: z.enum(["account", "card"]),
  due_date: z.iso.date(),
  card_paid_on: z.iso.date().nullable(),
  late_days: z.number().int(),
  amount: z.number().int(),
  /** 일수를 센 마지막 날이다. 환급을 마쳤으면 환급한 날, 아니면 오늘이다. */
  counted_through: z.iso.date(),
  sent: lateCompensationSentSchema.nullable(),
});

export const refundDetailSchema = z.object({
  id: z.number(),
  order_id: z.string(),
  order_name: text,
  /** 약관 기준 환불액이다. 창에서 조정한 신청도 조정 전 금액을 싣는다(REV-01-2#6). */
  amount: z.number(),
  /** 창에서 사유와 함께 조정한 금액이다(REV-01-2#5). 조정하지 않았으면 null 이다. */
  adjusted: z.object({ amount: z.number(), reason: z.string() }).nullable(),
  reason: text,
  status: refundStatusSchema,
  approval_status: z.string(),
  reject_reason: text,
  created_at: z.string(),
  /** 운영팀만 보는 관리자 메모(REV-02-1#2). 관리자 서버 API 로만 읽고 저장한다. */
  admin_memo: text,
  /** 환불을 신청한 사람이다(REV-02-1#1). 학생 본인이면 student, 아니면 학부모다. */
  requester_name: text,
  requester_role: z.enum(["student", "parent"]),
  /** 주문을 결제한 사람이다. 신청자와 다를 수 있다. */
  payer_name: text,
  student_name: text,
  /** 학생 명의 계좌가 없어 학부모 명의 계좌로 받는 신청이다. 카드 환불(토스)을 막고 현금 환급으로만 처리한다. */
  account_parent_named: z.boolean(),
  /** 결제한 회원(orders.user_id)의 회원 정보 휴대폰이다. 학부모 명의 계좌 신청에서만 채우고, 송금 전에 이 번호로 통화해 계좌를 확인한다. */
  payer_phone: text,
  /** 원 결제수단으로 돌려줄 수 있어 토스 취소로만 돌려준다. 토스가 취소 불가라고 답했거나 계좌를 거절했거나 학부모 명의 계좌이거나 결제 승인 키가 없을 때만 현금 환급을 보인다(서버도 WC132 로 막는다). */
  card_only: z.boolean(),
  /** 시스템이 만든 늦은 승인 환불이다. 결제 전액만 돌려줘 금액을 조정하지 못한다(서버도 WC135 로 막는다). */
  amount_fixed: z.boolean(),
  /** 토스가 환불 계좌를 거절했고 아직 새 계좌를 받지 못했다. 카드 환불을 다시 보내려면 계좌를 받아야 한다. */
  account_rejected: z.boolean(),
  /** 결제한 사람이 마이페이지에서 넣은 환불 계좌다. 현금 환급을 시작할 수 있는 신청에만 싣고 창이 미리 채운다(REV-01-2#7). */
  payer_account: refundAccountSchema.nullable(),
  /** 최대 환불 금액이다. 낸 금액에서 대장에 올라간 환불을 뺀 값이다(REV-01-2#5). */
  max_refund: z.number(),
  /** 결제사에 이미 보낸 환불 금액이다. 있으면 창은 이 금액으로만 다시 보낸다. 보낸 적이 없으면 null 이다. */
  sent_amount: z.number().nullable(),
  /** 결제사에서 더 취소할 수 있는 금액(balanceAmount)이다. 결제 키가 없거나 조회가 안 되면 null 이다. */
  provider_balance: z.number().nullable(),
  /** 신청한 항목의 이용권이 하나일 때만 싣는다. 구성이 여럿이면 보이는 법이 정해지지 않아 null 이다. */
  pass_usage: passUsageSchema.nullable(),
  /** 청약철회 기간 안 신청의 환급 처리 기한이다(신청한 날부터 3영업일, REV-01-2#6). 그 밖의 신청은 null 이다. */
  refund_due_date: z.iso.date().nullable(),
  /** 시스템이 만든 신청에서 결제수단과 시간대를 알 때만 싣는다. 그 밖에는 null 이다. */
  late_compensation: refundLateCompensationSchema.nullable(),
  order: z
    .object({
      list_amount: z.number().nullable(),
      discount_amount: z.number().nullable(),
      amount: z.number(),
      paid_at: text,
    })
    .nullable(),
});

// 완료 대기 줄 하나의 가리지 않은 계좌번호(REV-01-2#8). 두 원천의 id 는 겹칠 수 있어 출처를 같이 받는다.
export const refundCashAccountParams = z.object({
  source: z.enum(["request", "manual"]),
  id: z.coerce.number().int().positive(),
});

/** 현금처리중 대장 줄을 거두는 정정(REV-04#8). 사유는 꼭 받는다. */
export const REFUND_CORRECTION_REASON_MAX = 200;

export const refundLedgerCorrectBody = z.object({
  reason: z
    .string()
    .trim()
    .min(1, { error: "정정 사유를 입력해주세요." })
    .max(REFUND_CORRECTION_REASON_MAX),
});

/** 정정 줄(refund_ledger_corrections)의 id. */
export const refundLedgerCorrectionSchema = z.object({ id: z.number() });

export const refundCashAccountSchema = z.object({
  refund_account: z.string(),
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
      /** 받는 계좌. 계좌번호는 끝 네 자리만 남기고 * 로 가린다(REV-01-2#8). */
      refund_bank: z.string().nullable(),
      refund_account_masked: z.string().nullable(),
      refund_holder: z.string().nullable(),
    }),
  ),
});

// 내려받기(REV-01#18)는 목록과 같은 줄에 가리지 않은 계좌번호를 싣는다.
export const refundCashExportSchema = z.object({
  items: z.array(
    refundCashPendingListSchema.shape.items.element
      .omit({ refund_account_masked: true })
      .extend({ refund_account: z.string().nullable() }),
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

export const refundCountsSchema = z.object({
  waiting: z.number(),
  completed: z.number(),
});
