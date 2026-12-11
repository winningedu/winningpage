// confirm-payment 시나리오 표. 이전 핸들러(api/_routes/confirm-payment.ts, 삭제됨)가 낸 결과는 recorded/confirm-payment.json 에 있다.
// 이전 바디 { error, ... } 는 problem 으로 바뀌고 next 표가 그 매핑이다. 문구는 이전 것을 그대로 쓴다.
// problem 바디에서 status 는 HTTP 상태 자리라, 이전 바디의 status(주문 상태)와 approvalStatus 는 orderStatus, approvalStatus 로 싣는다.
// 성공 바디는 토스 응답에 access 를 얹은 그대로이고 ok 필드는 이전에도 없었다. access 안의 ok 는 그대로다.
// 로그인이 승인 호출 전에 필수가 되어 토큰 없는 요청은 401 이다(이전은 새 승인에 로그인을 요구하지 않았다).

import {
  json,
  type PaymentKit,
  problem,
  type Scenario,
  timeoutError,
} from "#api/_lib/payment/paymentParity.testkit.js";

const ORDER_ID = "order_1";
const PK = "pk_1";
const BODY = { paymentKey: PK, orderId: ORDER_ID, amount: 9000 };
const RETRY =
  "결제 승인 확인 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.";
const RECORD_FAIL =
  "결제 승인 처리 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.";

const order = (over: Record<string, unknown> = {}) => ({
  id: ORDER_ID,
  user_id: "student-1",
  parent_profile_id: "parent-1",
  amount: 9000,
  status: "pending",
  approval_status: "approved",
  payment_key: null,
  paid_at: null,
  raw: null,
  ...over,
});

const done = (over: Record<string, unknown> = {}) => ({
  status: "DONE",
  method: "카드",
  orderId: ORDER_ID,
  totalAmount: 9000,
  ...over,
});

const FINALIZED = {
  data: {
    ok: true,
    access: {
      ok: true,
      granted: ["growth"],
      service_keys: ["growth"],
      skipped: [],
      error: null,
      ledger_inserted: 1,
    },
  },
  error: null,
};

const CLAIMED = {
  data: { ok: true, started_at: "2026-12-07T00:00:00.000Z" },
  error: null,
};

const GRANT_OK = {
  data: {
    ok: true,
    granted: ["growth"],
    service_keys: ["growth"],
    skipped: [],
    ledger_inserted: 0,
  },
  error: null,
};

function base(kit: PaymentKit, row: Record<string, unknown> | null = order()) {
  kit.state.user = { id: "student-1", email: "s@example.com" } as never;
  kit.state.rows.orders = () => row;
  kit.state.rpc.fn_finalize_paid_order = () => FINALIZED;
  kit.state.rpc.fn_claim_order_payment = () => CLAIMED;
  kit.state.rpc.fn_grant_program_access_for_order = () => GRANT_OK;
}

const call = (
  name: string,
  setup: (kit: PaymentKit) => void,
  next?: Scenario["next"],
  extra: Partial<Scenario> = {},
): Scenario => ({
  name,
  body: BODY,
  setup,
  ...(next ? { next } : {}),
  ...extra,
});

const tossFail = (status: number, body: unknown) => (kit: PaymentKit) => {
  base(kit);
  kit.toss.mockResolvedValue(json(status, body));
};

const ALREADY = { code: "ALREADY_PROCESSED_PAYMENT", message: "이미 처리됨" };

const alreadyThen = (query: Response) => (kit: PaymentKit) => {
  base(kit);
  kit.toss
    .mockResolvedValueOnce(json(400, ALREADY))
    .mockResolvedValueOnce(query);
};

const processed = (status: string) =>
  problem(409, "ORDER_ALREADY_PROCESSED", "이미 처리된 결제입니다.", {
    orderStatus: status,
  });

export const confirmPaymentScenarios: Scenario[] = [
  {
    name: "필수 파라미터가 없으면 400",
    body: { orderId: ORDER_ID },
    setup: base,
    next: {
      body: problem(
        400,
        "MISSING_PARAMS",
        "필수 파라미터 누락(paymentKey/orderId/amount)",
      ),
    },
  },
  {
    name: "amount 가 0 이면 400",
    body: { ...BODY, amount: 0 },
    setup: base,
    next: {
      body: problem(
        400,
        "MISSING_PARAMS",
        "필수 파라미터 누락(paymentKey/orderId/amount)",
      ),
    },
  },
  call(
    "토스 시크릿이 없으면 500",
    (kit) => {
      base(kit);
      kit.env.TOSS_SECRET_KEY = "";
    },
    {
      body: problem(
        500,
        "TOSS_SECRET_MISSING",
        "서버에 TOSS_SECRET_KEY 가 설정되지 않았습니다.",
      ),
    },
  ),
  call(
    "결제 대상 학생이 QA 면 403 이고 토스를 부르지 않는다",
    (kit) => {
      base(kit);
      kit.state.rows.qa_accounts = (f) =>
        f.profile_id === "student-1" ? { profile_id: "student-1" } : null;
    },
    {
      body: problem(
        403,
        "QA_ACCOUNT_RESTRICTED",
        "QA 계정이라 이 기능은 작동하지 않아요.",
      ),
    },
  ),
  call(
    "결제하는 학부모가 QA 면 403",
    (kit) => {
      base(kit);
      kit.state.rows.qa_accounts = (f) =>
        f.profile_id === "parent-1" ? { profile_id: "parent-1" } : null;
    },
    {
      body: problem(
        403,
        "QA_ACCOUNT_RESTRICTED",
        "QA 계정이라 이 기능은 작동하지 않아요.",
      ),
    },
  ),
  call(
    "학부모 승인 전 주문은 409 이고 토스를 부르지 않는다",
    (kit) => base(kit, order({ approval_status: "pending" })),
    {
      body: problem(
        409,
        "ORDER_NOT_APPROVED",
        "학부모 승인이 완료되지 않은 주문입니다.",
        { orderStatus: "pending", approvalStatus: "pending" },
      ),
    },
  ),
  call("환불된 주문은 409", (kit) => base(kit, order({ status: "refunded" })), {
    body: problem(409, "ORDER_REFUNDED", "이미 환불된 주문입니다.", {
      orderStatus: "refunded",
    }),
  }),
  call("paid 이고 같은 결제 키면 소유자에게 멱등 응답과 재부여", (kit) =>
    base(
      kit,
      order({
        status: "paid",
        payment_key: PK,
        paid_at: "2026-12-05T00:00:00Z",
        raw: done(),
      }),
    ),
  ),
  call(
    "paid 인데 다른 결제 키면 409",
    (kit) => base(kit, order({ status: "paid", payment_key: "other" })),
    { body: processed("paid") },
  ),
  call(
    "paid 인데 저장된 키가 없으면 409",
    (kit) => base(kit, order({ status: "paid", payment_key: null })),
    { body: processed("paid") },
  ),
  call("paid 이고 소유자가 아니면 재부여 없이 not_order_owner", (kit) => {
    base(kit, order({ status: "paid", payment_key: PK, raw: done() }));
    kit.state.user = { id: "someone-else" } as never;
  }),
  call(
    "paid 이고 토큰이 없으면 이전은 not_order_owner, 새 라우트는 401",
    (kit) => base(kit, order({ status: "paid", payment_key: PK, raw: done() })),
    {
      status: 401,
      effects: "none",
      body: problem(401, "UNAUTHENTICATED", "로그인이 필요합니다."),
    },
    { headers: { authorization: "" } },
  ),
  call("paid 인데 user_id 가 없으면 order_has_no_user", (kit) =>
    base(
      kit,
      order({ status: "paid", payment_key: PK, user_id: null, raw: done() }),
    ),
  ),
  call("raw 가 없는 과거 paid 주문은 DONE 으로 역산한다", (kit) =>
    base(kit, order({ status: "paid", payment_key: PK, raw: null })),
  ),
  call(
    "waiting_deposit 은 승인 호출 없이 멱등 응답이고 부여하지 않는다",
    (kit) =>
      base(
        kit,
        order({
          status: "waiting_deposit",
          raw: done({ status: "WAITING_FOR_DEPOSIT" }),
        }),
      ),
  ),
  call(
    "waiting_deposit 에 raw 가 없으면 WAITING_FOR_DEPOSIT 으로 역산한다",
    (kit) => base(kit, order({ status: "waiting_deposit", raw: null })),
  ),
  call(
    "canceled 주문은 409",
    (kit) => base(kit, order({ status: "canceled" })),
    { body: processed("canceled") },
  ),
  call("주문 금액이 다르면 400", (kit) => base(kit, order({ amount: 8000 })), {
    body: problem(400, "AMOUNT_MISMATCH", "주문 금액이 일치하지 않습니다."),
  }),
  call(
    "쿠폰 재검증 RPC 가 실패하면 500 이고 주문을 failed 로 기록한다",
    (kit) => {
      base(kit);
      kit.state.rpc.fn_revalidate_order_coupons = () => ({
        data: null,
        error: { message: "rpc down" },
      });
    },
    { body: problem(500, "PAYMENT_CHECK_FAILED", RETRY) },
  ),
  call(
    "쿠폰이 무효면 409 이고 토스를 부르지 않는다",
    (kit) => {
      base(kit);
      kit.state.rpc.fn_revalidate_order_coupons = () => ({
        data: [
          { ok: true, coupon_id: "c0" },
          { ok: false, coupon_id: "c1", reason: "already_used" },
        ],
        error: null,
      });
    },
    {
      body: problem(
        409,
        "COUPON_INVALID",
        "적용한 쿠폰을 사용할 수 없어 결제를 진행하지 못했습니다. 쿠폰을 다시 선택해 주세요.",
        { couponId: "c1", reason: "already_used" },
      ),
    },
  ),
  call("카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다", (kit) => {
    base(kit);
    kit.toss.mockResolvedValue(json(200, done()));
  }),
  {
    name: "amount 가 문자열이어도(브라우저가 URL 에서 읽은 값) 같은 금액이면 통과한다",
    body: { ...BODY, amount: "9000" },
    setup: (kit) => {
      base(kit);
      kit.toss.mockResolvedValue(json(200, done()));
    },
  },
  call("실패했던(failed) 주문은 재시도할 수 있다", (kit) => {
    base(kit, order({ status: "failed" }));
    kit.toss.mockResolvedValue(json(200, done()));
  }),
  call(
    "가상계좌 승인은 waiting_deposit 으로 확정하고 paid_at 을 비운다",
    (kit) => {
      base(kit);
      kit.toss.mockResolvedValue(
        json(
          200,
          done({
            status: "WAITING_FOR_DEPOSIT",
            method: "가상계좌",
            virtualAccount: { accountNumber: "1" },
          }),
        ),
      );
      kit.state.rpc.fn_finalize_paid_order = () => ({
        data: { ok: true, access: { ok: true, granted: [], skipped: [] } },
        error: null,
      });
    },
  ),
  call(
    "권한 부여가 실패해도 승인 응답은 200 이고 access 에 실패가 실린다",
    (kit) => {
      base(kit);
      kit.toss.mockResolvedValue(json(200, done()));
      kit.state.rpc.fn_finalize_paid_order = () => ({
        data: {
          ok: true,
          access: { ok: false, granted: [], error: "boom", skipped: [] },
        },
        error: null,
      });
    },
  ),
  call(
    "확정 RPC 가 ok:false 면 500",
    (kit) => {
      base(kit);
      kit.toss.mockResolvedValue(json(200, done()));
      kit.state.rpc.fn_finalize_paid_order = () => ({
        data: { ok: false, error: "amount_changed" },
        error: null,
      });
    },
    { body: problem(500, "PAYMENT_RECORD_FAILED", RECORD_FAIL) },
  ),
  call(
    "확정 RPC 오류면 500",
    (kit) => {
      base(kit);
      kit.toss.mockResolvedValue(json(200, done()));
      kit.state.rpc.fn_finalize_paid_order = () => ({
        data: null,
        error: { message: "db" },
      });
    },
    { body: problem(500, "PAYMENT_RECORD_FAILED", RECORD_FAIL) },
  ),
  call(
    "토스가 승인을 거절하면 상태를 그대로 올리고 주문을 failed 로 기록한다",
    tossFail(400, { code: "REJECT_CARD_COMPANY", message: "카드사 거절" }),
    {
      body: problem(400, "TOSS_CONFIRM_FAILED", "카드사 거절", {
        tossCode: "REJECT_CARD_COMPANY",
      }),
    },
  ),
  call("토스 거절에 메시지가 없으면 고정 문구", tossFail(500, {}), {
    body: problem(500, "TOSS_CONFIRM_FAILED", "결제 승인 실패"),
  }),
  call(
    "이미 처리된 결제의 재조회가 DONE 이면 성공 경로에 합류한다",
    alreadyThen(json(200, done())),
  ),
  call(
    "이미 처리된 결제의 재조회가 WAITING_FOR_DEPOSIT 이면 성공 경로에 합류한다",
    alreadyThen(json(200, done({ status: "WAITING_FOR_DEPOSIT" }))),
  ),
  call(
    "이미 처리된 결제의 재조회가 CANCELED 면 409 이고 주문을 건드리지 않는다",
    alreadyThen(json(200, { status: "CANCELED" })),
    {
      body: problem(409, "ORDER_ALREADY_PROCESSED", "이미 처리된 결제입니다.", {
        tossStatus: "CANCELED",
      }),
    },
  ),
  call(
    "이미 처리된 결제의 재조회가 실패하면 상태를 올리고 주문을 failed 로 기록한다",
    alreadyThen(json(404, { code: "NOT_FOUND_PAYMENT", message: "없음" })),
    {
      body: problem(400, "TOSS_CONFIRM_FAILED", "이미 처리됨", {
        tossCode: "ALREADY_PROCESSED_PAYMENT",
      }),
    },
  ),
  call(
    "ALREADY_PROCESSED 접두어 코드도 같은 취급이다",
    (kit) => {
      base(kit);
      kit.toss
        .mockResolvedValueOnce(
          json(400, { code: "ALREADY_PROCESSED_X", message: "m" }),
        )
        .mockResolvedValueOnce(json(200, { status: "EXPIRED" }));
    },
    {
      body: problem(409, "ORDER_ALREADY_PROCESSED", "이미 처리된 결제입니다.", {
        tossStatus: "EXPIRED",
      }),
    },
  ),
  call(
    "토스 승인이 타임아웃되면 500 이고 주문은 pending 으로 남는다",
    (kit) => {
      base(kit);
      kit.toss.mockRejectedValueOnce(timeoutError());
    },
    {
      body: problem(
        500,
        "INTERNAL_ERROR",
        "결제 승인 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    },
  ),
  call(
    "이미 처리된 결제의 재조회가 타임아웃되면 500",
    (kit) => {
      base(kit);
      kit.toss
        .mockResolvedValueOnce(json(400, ALREADY))
        .mockRejectedValueOnce(timeoutError());
    },
    {
      body: problem(
        500,
        "INTERNAL_ERROR",
        "결제 승인 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    },
  ),
  call(
    "주문이 없으면 요청 금액으로 토스를 호출하고 권한은 주지 않는다",
    (kit) => {
      base(kit, null);
      kit.toss.mockResolvedValue(json(200, done()));
    },
  ),
];
