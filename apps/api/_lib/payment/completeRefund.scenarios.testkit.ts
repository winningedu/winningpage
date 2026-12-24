// complete-refund 시나리오 표. 이전 핸들러(api/_routes/complete-refund.ts, 삭제됨)가 낸 결과는 recorded/complete-refund.json 에 있다.
// 이전 바디가 이미 problem 이라 문구를 바꾼 시나리오(next)만 빼고 그대로 같아야 한다.

import {
  json,
  type PaymentKit,
  problem,
  type Scenario,
  timeoutError,
} from "#api/_lib/payment/paymentParity.testkit.js";

interface RefundRow {
  id: number;
  order_id: string;
  amount: number;
  reason: string;
  status: string;
  approval_status: string;
  refund_bank: string | null;
  refund_account: string | null;
  refund_holder: string | null;
}

const REFUND: RefundRow = {
  id: 7,
  order_id: "o1",
  amount: 5000,
  reason: "단순 변심",
  status: "approved",
  approval_status: "approved",
  refund_bank: null,
  refund_account: null,
  refund_holder: null,
};

const CANCELLED = {
  cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] 단순 변심" }],
};

function base(kit: PaymentKit, overrides: Partial<RefundRow> = {}) {
  kit.state.rows.profiles = () => ({ role: "admin" });
  kit.state.rows.refund_requests = () => ({ ...REFUND, ...overrides });
  kit.state.rows.orders = () => ({ id: "o1", payment_key: "pk1", raw: {} });
  kit.state.rpc.fn_admin_effective_permissions = () => ({
    data: [{ resource_key: "refundRequests", level: "edit" }],
    error: null,
  });
  kit.toss.mockImplementation(async () => json(200, { cancels: [] }));
  kit.userRpc.mockResolvedValue({
    data: { id: 7, status: "completed" },
    error: null,
  });
}

const call = (
  name: string,
  setup: (kit: PaymentKit) => void,
  body: unknown = { refundRequestId: 7 },
): Scenario => ({ name, body, setup });

// 처리할 수 없는 상태의 안내는 "이미 처리된 신청입니다"다(REV-01-2#9). 이전 핸들러의 문구에서 바뀌었다.
const notProcessable = (name: string, status: string): Scenario => ({
  ...call(name, (kit) => base(kit, { status })),
  next: {
    body: problem(
      409,
      "WC036",
      "이미 처리된 신청입니다. 창을 다시 열어 주세요.",
    ),
  },
});

export const completeRefundScenarios: Scenario[] = [
  call("보기 권한뿐이면 403", (kit) => {
    base(kit);
    kit.state.rpc.fn_admin_effective_permissions = () => ({
      data: [{ resource_key: "refundRequests", level: "view" }],
      error: null,
    });
  }),
  call("QA 관리자는 403 QA_ACCOUNT_READ_ONLY", (kit) => {
    base(kit);
    kit.state.rows.qa_accounts = () => ({ profile_id: "profile-1" });
  }),
  call("refundRequestId 없음은 400 VALIDATION_FAILED", base, {}),
  call("문자열 id 도 받는다", base, { refundRequestId: "7" }),
  call("없는 환불 신청은 404", (kit) => {
    base(kit);
    kit.state.rows.refund_requests = () => null;
  }),
  call("이미 완료된 건은 alreadyCompleted", (kit) =>
    base(kit, { status: "completed" }),
  ),
  call("승인 전 신청은 409 WC035", (kit) =>
    base(kit, { approval_status: "pending" }),
  ),
  notProcessable("거절 상태는 409 WC036", "rejected"),
  notProcessable("접수 상태는 409 WC036", "requested"),
  notProcessable("검토중 상태는 409 WC036", "reviewing"),
  notProcessable("현금처리중 상태는 409 WC036", "cash_pending"),
  call("이전 처리중 건은 카드 환불을 진행한다", (kit) => {
    base(kit, { status: "processing" });
    kit.toss.mockResolvedValueOnce(json(200, CANCELLED));
  }),
  call("주문이 없으면 404", (kit) => {
    base(kit);
    kit.state.rows.orders = () => null;
  }),
  call("승인 키가 없으면 409 PAYMENT_KEY_MISSING", (kit) => {
    base(kit);
    kit.state.rows.orders = () => ({ id: "o1", payment_key: " ", raw: {} });
  }),
  call("토스 시크릿이 없으면 500", (kit) => {
    base(kit);
    kit.env.TOSS_SECRET_KEY = "";
  }),
  call("결제 조회 타임아웃은 500", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss.mockRejectedValueOnce(timeoutError());
  }),
  call("취소 요청 타임아웃은 500", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss
      .mockResolvedValueOnce(json(200, { cancels: [] }))
      .mockRejectedValueOnce(timeoutError());
  }),
  call("결제 조회 실패는 502 TOSS_QUERY_FAILED", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss.mockResolvedValueOnce(
      json(404, {
        code: "NOT_FOUND_PAYMENT",
        message: "결제를 찾을 수 없어요",
      }),
    );
  }),
  call("결제 조회 실패에 메시지가 없으면 고정 문구", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss.mockResolvedValueOnce(json(500, {}));
  }),
  call("가상계좌인데 환불계좌가 없으면 422", (kit) => {
    base(kit);
    kit.state.rows.orders = () => ({
      id: "o1",
      payment_key: "pk1",
      raw: { virtualAccount: { accountNumber: "1" } },
    });
  }),
  call("가상계좌 환불은 환불계좌를 취소 요청에 싣는다", (kit) => {
    base(kit, {
      refund_bank: "088",
      refund_account: "110-1234-5678",
      refund_holder: "홍길동",
    });
    kit.state.rows.orders = () => ({
      id: "o1",
      payment_key: "pk1",
      raw: { virtualAccount: { accountNumber: "1" } },
    });
    kit.toss.mockReset();
    kit.toss
      .mockResolvedValueOnce(json(200, { cancels: [] }))
      .mockResolvedValueOnce(json(200, CANCELLED));
  }),
  call("취소 실패는 토스 상태를 유지한다", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss
      .mockResolvedValueOnce(json(200, { cancels: [] }))
      .mockResolvedValueOnce(
        json(400, { code: "ALREADY_CANCELED_PAYMENT", message: "이미 취소됨" }),
      );
  }),
  call("취소 실패에 메시지가 없으면 고정 문구", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss
      .mockResolvedValueOnce(json(200, { cancels: [] }))
      .mockResolvedValueOnce(json(400, {}));
  }),
  call(
    "새 취소는 환불 건 고정 Idempotency-Key 와 태그 사유로 나간다",
    (kit) => {
      base(kit);
      kit.toss.mockReset();
      kit.toss
        .mockResolvedValueOnce(json(200, { cancels: [] }))
        .mockResolvedValueOnce(json(200, CANCELLED));
    },
  ),
  call(
    "새 취소 응답에 매칭 항목이 없으면 응답 원본을 증빙으로 저장한다",
    (kit) => {
      base(kit);
      kit.toss.mockReset();
      kit.toss
        .mockResolvedValueOnce(json(200, { cancels: [] }))
        .mockResolvedValueOnce(json(200, { cancels: [], status: "CANCELED" }));
    },
  ),
  call(
    "기취소가 있으면 새 취소 없이 증빙을 저장하고 어드민 토큰으로 완료한다",
    (kit) => {
      base(kit);
      kit.toss.mockReset();
      kit.toss.mockResolvedValueOnce(json(200, CANCELLED));
    },
  ),
  call("증빙 저장이 실패해도 완료를 이어간다", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss.mockResolvedValueOnce(json(200, CANCELLED));
    kit.state.updateErrors.refund_requests = () => ({ message: "x" });
  }),
  call("완료 RPC 가 WC 코드로 실패하면 409 이고 그 코드를 쓴다", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss.mockResolvedValueOnce(json(200, CANCELLED));
    kit.userRpc.mockResolvedValue({
      data: null,
      error: { message: "환불 완료된 주문", code: "WC039" },
    });
  }),
  call("완료 RPC 오류에 코드가 없으면 고정 문구", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss.mockResolvedValueOnce(json(200, CANCELLED));
    kit.userRpc.mockResolvedValue({
      data: null,
      error: { message: "내부 스택 raw" },
    });
  }),
  call("WC 가 아닌 DB 오류 코드는 응답에 싣지 않는다", (kit) => {
    base(kit);
    kit.toss.mockReset();
    kit.toss.mockResolvedValueOnce(json(200, CANCELLED));
    kit.userRpc.mockResolvedValue({
      data: null,
      error: { message: 'relation "x" does not exist', code: "42P01" },
    });
  }),
];
