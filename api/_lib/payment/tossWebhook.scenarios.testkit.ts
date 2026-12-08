// toss-webhook 시나리오 표. 이전 핸들러(api/_routes/toss-webhook.ts, 삭제됨)가 낸 결과는 recorded/toss-webhook.json 에 있다.
// 토스는 상태 코드만 읽는다. 상태는 모두 그대로 두고, 바디는 Hono 모양(오류는 problem, 성공은 리소스 자체이고 ok 필드 없음)으로 바꾼다.
// 이전 바디 { error } 가 problem 으로 바뀌는 곳만 next 에 적는다.

import {
  json,
  type PaymentKit,
  problem,
  type Scenario,
  timeoutError,
} from "./paymentParity.testkit.js";

const ORDER_ID = "order_1";

const order = (over: Record<string, unknown> = {}) => ({
  id: ORDER_ID,
  user_id: "student-1",
  status: "waiting_deposit",
  approval_status: "approved",
  paid_at: null,
  raw: {},
  ...over,
});

const payment = (status: string, over: Record<string, unknown> = {}) => ({
  status,
  method: "가상계좌",
  approvedAt: "2026-12-06T01:00:00+00:00",
  ...over,
});

const GRANTED = {
  ok: true,
  granted: ["growth"],
  serviceKeys: ["growth"],
  skipped: [],
  error: null,
  ledgerInserted: 1,
};

const FINALIZE_OK = {
  data: {
    ok: true,
    access: {
      ok: true,
      granted: ["growth"],
      service_keys: ["growth"],
      skipped: [],
      ledger_inserted: 1,
    },
  },
  error: null,
};

function base(
  kit: PaymentKit,
  tossBody: unknown,
  row: Record<string, unknown> | null = order(),
) {
  kit.state.rows.orders = () => row;
  kit.toss.mockResolvedValue(json(200, tossBody));
}

const call = (
  name: string,
  setup: (kit: PaymentKit) => void,
  next?: Scenario["next"],
  body: unknown = { orderId: ORDER_ID },
): Scenario => ({ name, body, setup, ...(next ? { next } : {}) });

const MESSAGE_500 = "토스 웹훅 처리에 실패했습니다.";

export const tossWebhookScenarios: Scenario[] = [
  call("orderId 가 없으면 200 으로 닫는다", () => {}, undefined, {}),
  call(
    "data.orderId 형태도 받는다",
    (kit) => base(kit, payment("WAITING_FOR_DEPOSIT")),
    undefined,
    { eventType: "PAYMENT_STATUS_CHANGED", data: { orderId: ORDER_ID } },
  ),
  call(
    "토스 시크릿이 없으면 500",
    (kit) => {
      base(kit, payment("DONE"));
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
  call("주문 조회가 영구 오류면 200 으로 닫는다", (kit) => {
    base(kit, payment("DONE"));
    kit.selectErrors.orders = { code: "23505", message: "dup" };
  }),
  call(
    "주문 조회가 일시 오류면 500 으로 재시도를 부른다",
    (kit) => {
      base(kit, payment("DONE"));
      kit.selectErrors.orders = { code: "08006", message: "conn" };
    },
    { body: problem(500, "INTERNAL_ERROR", MESSAGE_500) },
  ),
  call("주문이 없으면 200 으로 닫는다", (kit) =>
    base(kit, payment("DONE"), null),
  ),
  call("환불 종결 주문은 토스를 부르지 않고 200 으로 닫는다", (kit) =>
    base(kit, payment("CANCELED"), order({ status: "refunded" })),
  ),
  call(
    "저장된 secret 과 다른 secret 은 200 으로 닫는다",
    (kit) => base(kit, payment("DONE"), order({ raw: { secret: "abc" } })),
    undefined,
    { orderId: ORDER_ID, secret: "other" },
  ),
  call(
    "토스 조회가 실패하면 502",
    (kit) => {
      kit.state.rows.orders = () => order();
      kit.toss.mockResolvedValue(
        json(404, { code: "NOT_FOUND_PAYMENT", message: "결제 없음" }),
      );
    },
    {
      body: problem(502, "TOSS_QUERY_FAILED", "결제 없음", {
        tossCode: "NOT_FOUND_PAYMENT",
      }),
    },
  ),
  call(
    "토스 조회 실패에 메시지가 없으면 고정 문구",
    (kit) => {
      kit.state.rows.orders = () => order();
      kit.toss.mockResolvedValue(json(500, {}));
    },
    {
      status: 502,
      body: problem(502, "TOSS_QUERY_FAILED", "토스 결제 조회 실패"),
    },
  ),
  call(
    "토스 조회가 타임아웃되면 500 이고 주문을 바꾸지 않는다",
    (kit) => {
      kit.state.rows.orders = () => order();
      kit.toss.mockRejectedValue(timeoutError());
    },
    { body: problem(500, "INTERNAL_ERROR", MESSAGE_500) },
  ),
  call("지원하지 않는 토스 상태는 200 으로 닫는다", (kit) =>
    base(kit, payment("IN_PROGRESS")),
  ),
  call("미승인 주문의 paid 전이는 200 으로 닫는다", (kit) =>
    base(kit, payment("DONE"), order({ approval_status: "pending" })),
  ),
  call("상태가 그대로인 입금 대기는 unchanged", (kit) =>
    base(kit, payment("WAITING_FOR_DEPOSIT")),
  ),
  call("입금 대기로 새로 바뀌면 주문을 갱신한다", (kit) =>
    base(kit, payment("WAITING_FOR_DEPOSIT"), order({ status: "pending" })),
  ),
  call(
    "입금 확인(paid 전이)은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
    (kit) => {
      base(kit, payment("DONE"));
      kit.state.rpc.fn_finalize_paid_order = () => FINALIZE_OK;
    },
  ),
  call("권한 부여가 실패하면 raw 에 실패 표식을 남기고 200", (kit) => {
    base(kit, payment("DONE"));
    kit.state.rpc.fn_finalize_paid_order = () => ({
      data: {
        ok: true,
        access: { ok: false, granted: [], error: "boom", skipped: [] },
      },
      error: null,
    });
  }),
  call("확정 RPC 가 영구 오류면 200 으로 닫는다", (kit) => {
    base(kit, payment("DONE"));
    kit.state.rpc.fn_finalize_paid_order = () => ({
      data: null,
      error: { code: "23514", message: "check" },
    });
  }),
  call(
    "확정 RPC 가 일시 오류면 500",
    (kit) => {
      base(kit, payment("DONE"));
      kit.state.rpc.fn_finalize_paid_order = () => ({
        data: null,
        error: { code: "08006", message: "conn" },
      });
    },
    { body: problem(500, "INTERNAL_ERROR", MESSAGE_500) },
  ),
  call(
    "확정 RPC 가 ok:false 면 500 과 결과",
    (kit) => {
      base(kit, payment("DONE"));
      kit.state.rpc.fn_finalize_paid_order = () => ({
        data: { ok: false, error: "no_row" },
        error: null,
      });
    },
    {
      body: problem(500, "ORDER_FINALIZE_FAILED", "주문 확정 실패", {
        finalize: { ok: false, error: "no_row" },
      }),
    },
  ),
  call(
    "이미 paid 인 주문의 재전송은 부여만 다시 시도한다(회수 복원 없음)",
    (kit) => {
      base(
        kit,
        payment("DONE"),
        order({ status: "paid", paid_at: "2026-12-05T00:00:00Z" }),
      );
      kit.state.rpc.fn_grant_program_access_for_order = () => ({
        data: {
          ok: true,
          granted: GRANTED.granted,
          service_keys: GRANTED.serviceKeys,
          skipped: [],
          ledger_inserted: 0,
        },
        error: null,
      });
    },
  ),
  call("재전송 부여가 실패하면 raw 에 표식을 남기고 200", (kit) => {
    base(kit, payment("DONE"), order({ status: "paid" }));
    kit.state.rpc.fn_grant_program_access_for_order = () => ({
      data: null,
      error: { message: "fk" },
    });
  }),
  call("재전송 부여가 성공하면 이전 실패 표식을 지운다", (kit) => {
    base(
      kit,
      payment("DONE"),
      order({ status: "paid", raw: { access_grant_error: { error: "x" } } }),
    );
    kit.state.rpc.fn_grant_program_access_for_order = () => ({
      data: { ok: true, granted: ["growth"], service_keys: [], skipped: [] },
      error: null,
    });
  }),
  call(
    "취소는 주문을 canceled 로 바꾸고 권한을 회수한다(승인된 적 있음은 refunded)",
    (kit) => {
      base(kit, payment("CANCELED"), order({ status: "paid" }));
      kit.state.rpc.fn_revoke_program_access_for_order = () => ({
        data: { ok: true, revoked: ["growth"], skipped: [], ledger_closed: 1 },
        error: null,
      });
    },
  ),
  call("승인된 적 없는 만료는 cancelled 로 회수한다", (kit) => {
    base(
      kit,
      { status: "EXPIRED", method: "가상계좌" },
      order({ status: "pending" }),
    );
    kit.state.rpc.fn_revoke_program_access_for_order = () => ({
      data: { ok: true, revoked: [], skipped: [], ledger_closed: 0 },
      error: null,
    });
  }),
  call("부분 취소에 잔액이 남으면 회수하지 않는다", (kit) => {
    base(
      kit,
      payment("PARTIAL_CANCELED", { balanceAmount: 1000 }),
      order({ status: "paid" }),
    );
  }),
  call("부분 취소의 잔액이 0 이면 회수한다", (kit) => {
    base(
      kit,
      payment("PARTIAL_CANCELED", { balanceAmount: 0 }),
      order({ status: "paid" }),
    );
    kit.state.rpc.fn_revoke_program_access_for_order = () => ({
      data: { ok: true, revoked: [], skipped: [] },
      error: null,
    });
  }),
  call("이미 canceled 인 주문의 재전송도 회수를 다시 시도한다", (kit) => {
    base(kit, payment("CANCELED"), order({ status: "canceled" }));
    kit.state.rpc.fn_revoke_program_access_for_order = () => ({
      data: { ok: true, revoked: [], skipped: [] },
      error: null,
    });
  }),
  call(
    "회수가 실패하면 500 과 결과",
    (kit) => {
      base(kit, payment("CANCELED"), order({ status: "paid" }));
      kit.state.rpc.fn_revoke_program_access_for_order = () => ({
        data: null,
        error: { message: "db" },
      });
    },
    {
      body: problem(
        500,
        "PROGRAM_ACCESS_REVOKE_FAILED",
        "program_access 회수 실패",
        {
          revoke: {
            ok: false,
            revoked: [],
            serviceKeys: [],
            skipped: [],
            error: "db",
          },
        },
      ),
    },
  ),
  call("ABORTED 는 failed 로 갱신한다", (kit) =>
    base(kit, payment("ABORTED"), order({ status: "pending" })),
  ),
  call("주문 갱신이 영구 오류면 200 으로 닫는다", (kit) => {
    base(kit, payment("WAITING_FOR_DEPOSIT"), order({ status: "pending" }));
    kit.state.updateErrors.orders = () => ({ code: "WC039", message: "x" });
  }),
  call(
    "주문 갱신이 일시 오류면 500",
    (kit) => {
      base(kit, payment("WAITING_FOR_DEPOSIT"), order({ status: "pending" }));
      kit.state.updateErrors.orders = () => ({ code: "08006", message: "x" });
    },
    { body: problem(500, "INTERNAL_ERROR", MESSAGE_500) },
  ),
];
