// POST /api/toss-webhook (Hono). 이전 핸들러와 같은 상태, 같은 DB 쓰기, RPC, 토스 조회를 내는지 시나리오 표로 본다.
// 이전 결과는 apps/api/_lib/payment/recorded/toss-webhook.json 에 있고, 바디가 바뀌는 곳은 시나리오의 next 표가 정한다.
// 토스는 상태 코드만 읽으므로 상태는 모두 같다. 다른 점: 오류 바디가 problem, 성공 바디에서 ok 필드 제거, 405 에 Allow 헤더.
// 인증과 Idempotency-Key 는 없다(토스가 호출한다). 웹훅 재전송은 상태 확인과 멱등 RPC 가 막는다.
// 그 밖의 차이: 일시 오류의 500 바디는 예외 원문 대신 고정 문구이고, 깨진 JSON 본문은 400 이다(이전은 Vercel 본문 파서가 먼저 막았다). 서버 설정 오류는 공통 500 문구다.
// 이전 바디의 detail(주문 확정 결과)과 revoke 는 problem 확장 멤버 finalize, revoke 로 싣는다.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  assertUniqueNames,
  createPaymentKit,
  effectsOf,
  expectParity,
  json,
  PAYMENT_ENV,
  type PaymentKit,
  type Recorded,
  requestScenario,
} from "#api/_lib/payment/paymentParity.testkit.js";
import { tossWebhookScenarios } from "#api/_lib/payment/tossWebhook.scenarios.testkit.js";

const hoisted = vi.hoisted(() => ({
  current: null as unknown as PaymentKit,
  toss: vi.fn(),
  userRpc: vi.fn(),
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => {
  const { recordingAdmin } = await import(
    "#api/_lib/payment/paymentParity.testkit.js"
  );
  return {
    ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
    createSupabaseAdmin: () => recordingAdmin(hoisted.current),
  };
});
vi.mock("#api/_lib/outbound.js", () => ({
  outboundFetch: (...args: unknown[]) => hoisted.toss(...args),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { payment } from "#api/_routes/payment/app.js";

const app = createRootApp().route("/api", payment);
const recorded = JSON.parse(
  readFileSync(
    new URL("../../_lib/payment/recorded/toss-webhook.json", import.meta.url),
    "utf8",
  ),
) as Record<string, Recorded>;

// 토스는 토큰도 멱등 키도 보내지 않는다.
const FROM_TOSS = { authorization: "", "idempotency-key": "" };

function newKit(): PaymentKit {
  hoisted.toss.mockReset();
  hoisted.userRpc.mockReset();
  const kit = createPaymentKit(hoisted.toss, hoisted.userRpc);
  hoisted.current = kit;
  return kit;
}

function applyEnv(kit: PaymentKit) {
  for (const [key, value] of Object.entries({ ...PAYMENT_ENV, ...kit.env })) {
    vi.stubEnv(key, value);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T00:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("이전 핸들러와 같은 결과", () => {
  test("시나리오 이름이 겹치지 않는다", () => {
    assertUniqueNames(tossWebhookScenarios);
  });

  test.each(tossWebhookScenarios.map((s) => [s.name, s] as const))(
    "%s",
    async (_name, scenario) => {
      const kit = newKit();
      scenario.setup(kit);
      applyEnv(kit);
      const actual = await requestScenario(app, "/api/toss-webhook", {
        ...scenario,
        headers: FROM_TOSS,
      });
      expectParity(scenario, recorded[scenario.name], actual, effectsOf(kit));
    },
  );
});

// 가상계좌 입금 확인도 확정 RPC 로 주문을 paid 로 바꾸므로, 승인 때와 같은 규칙으로 테스트 키 결제를 표시한다.
describe("테스트 키 입금 확인 표시", () => {
  const sample = tossWebhookScenarios.find(
    (scenario) =>
      scenario.name ===
      "입금 확인(paid 전이)은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!sample) throw new Error("기준 시나리오가 없다");

  const finalizeArgsWith = async (secretKey: string) => {
    const kit = newKit();
    sample.setup(kit);
    kit.env.TOSS_SECRET_KEY = secretKey;
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/toss-webhook", {
      ...sample,
      headers: FROM_TOSS,
    });
    expect(actual.status).toBe(200);
    const call = kit.rpcCalls.find(
      (rpc) => rpc.name === "fn_finalize_paid_order",
    );
    if (!call) throw new Error("확정 RPC 가 불리지 않았다");
    return call.args as Record<string, unknown>;
  };

  test("test_ 키면 확정 RPC 에 p_is_test_payment=true 를 넘긴다", async () => {
    expect((await finalizeArgsWith("test_sk_sandbox")).p_is_test_payment).toBe(
      true,
    );
  });

  test("라이브 키면 표시를 넘기지 않아 기존 호출과 같다", async () => {
    expect(await finalizeArgsWith("live_sk_real")).not.toHaveProperty(
      "p_is_test_payment",
    );
  });
});

describe("Hono 규칙이 강제하는 차이", () => {
  const sample = tossWebhookScenarios.find(
    (scenario) =>
      scenario.name ===
      "입금 확인(paid 전이)은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!sample) throw new Error("기준 시나리오가 없다");

  test("로그인도 멱등 키도 요구하지 않는다", async () => {
    const kit = newKit();
    sample.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/toss-webhook", {
      ...sample,
      headers: FROM_TOSS,
    });
    expect(actual.status).toBe(200);
    expect(kit.state.getUserCalls).toBe(0);
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_idempotency_claim",
    );
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const kit = newKit();
    applyEnv(kit);
    const response = await app.request("/api/toss-webhook", { method: "GET" });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});

// 부분취소(PARTIAL_CANCELED)에 잔액이 남으면 주문은 그대로 둔다(제안 r4 H1). 상태 변경, 확정 RPC, 권한 회수와 복구, 늦은 승인 자동 취소는 모두 하지 않는다.
describe("부분 취소에 잔액이 남으면 주문을 건드리지 않는다", () => {
  const partial = { status: "PARTIAL_CANCELED", balanceAmount: 1000 };

  test.each([
    ["paid", "approved"],
    ["paid", "rejected"],
    ["canceled", "approved"],
  ])(
    "orders.status %s, 승인 %s 주문은 업데이트, RPC, 취소 호출 없이 200 으로 닫는다",
    async (status, approvalStatus) => {
      const kit = newKit();
      kit.state.rows.orders = () => ({
        id: "order_1",
        user_id: "student-1",
        status,
        approval_status: approvalStatus,
        paid_at: "2026-12-06T01:00:00+00:00",
        raw: {},
      });
      kit.toss.mockResolvedValue(json(200, partial));
      applyEnv(kit);

      const actual = await requestScenario(app, "/api/toss-webhook", {
        name: "partial-balance",
        body: { orderId: "order_1" },
        setup: () => {},
        headers: FROM_TOSS,
      });

      expect(actual.status).toBe(200);
      expect(actual.body).toMatchObject({ unchanged: true, status });
      const effects = effectsOf(kit);
      expect(effects.updates).toEqual([]);
      expect(effects.rpcs).toEqual([]);
      expect(effects.toss).toHaveLength(1);
    },
  );
});

describe("토스 호출 옵션", () => {
  test("토스 호출은 프록시 없이 60초 타임아웃으로 나간다", async () => {
    const scenario = tossWebhookScenarios.find(
      (s) =>
        s.name ===
        "입금 확인(paid 전이)은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
    );
    if (!scenario) throw new Error("기준 시나리오가 없다");
    const kit = newKit();
    scenario.setup(kit);
    applyEnv(kit);
    await requestScenario(app, "/api/toss-webhook", scenario);
    expect(hoisted.toss).toHaveBeenCalled();
    for (const [, init] of hoisted.toss.mock.calls) {
      expect(init).toMatchObject({ direct: true, timeoutMs: 60_000 });
    }
  });
});

// 승인 표시가 남은 채 5분이 지나 학부모가 반려하거나 대체한 주문에 토스가 나중에 DONE 을 알리는 경우(사용자 결정 2026-12-07).
// 돈만 빠져나가고 권한은 없는 상태가 되므로 웹훅이 토스 결제를 전액 취소해 돌려준다.
describe("반려, 대체된 주문의 늦은 승인은 자동 취소한다", () => {
  const ORDER_ID = "order_1";
  const PAYMENT_KEY = "pay_key_1";
  const CANCEL_URL = `https://api.tosspayments.com/v1/payments/${PAYMENT_KEY}/cancel`;
  const done = {
    status: "DONE",
    paymentKey: PAYMENT_KEY,
    method: "카드",
    approvedAt: "2026-12-06T23:50:00+00:00",
  };
  const closedOrder = (over: Record<string, unknown> = {}) => ({
    id: ORDER_ID,
    user_id: "parent-1",
    status: "canceled",
    approval_status: "rejected",
    paid_at: null,
    raw: { kept: true },
    ...over,
  });

  async function send(kit: PaymentKit) {
    applyEnv(kit);
    return requestScenario(app, "/api/toss-webhook", {
      name: "auto-cancel",
      body: { orderId: ORDER_ID },
      setup: () => {},
      headers: FROM_TOSS,
    });
  }

  test.each(["rejected", "superseded"])(
    "%s 주문에 DONE 이 오면 토스 결제를 전액 취소하고 주문 기록과 처리완료 환불을 한 RPC 로 남긴다",
    async (approvalStatus) => {
      const kit = newKit();
      kit.state.rows.orders = () =>
        closedOrder({ approval_status: approvalStatus });
      const cancelEntry = { transactionKey: "tx_1", cancelAmount: 10000 };
      const canceled = {
        status: "CANCELED",
        paymentKey: PAYMENT_KEY,
        cancels: [cancelEntry],
      };
      kit.toss
        .mockResolvedValueOnce(json(200, done))
        .mockResolvedValueOnce(json(200, canceled));
      kit.state.rpc.fn_record_auto_cancel = () => ({
        data: { id: 42 },
        error: null,
      });

      const actual = await send(kit);

      expect(actual).toEqual({
        status: 200,
        body: { status: "canceled", autoCanceled: true },
      });
      const effects = effectsOf(kit);
      expect(effects.toss).toHaveLength(2);
      expect(effects.toss[1]).toMatchObject({
        method: "POST",
        url: CANCEL_URL,
        headers: { "Idempotency-Key": `auto-cancel-${ORDER_ID}` },
      });
      // cancelAmount 를 넣지 않으면 전액 취소다.
      expect(effects.toss[1]?.body).not.toHaveProperty("cancelAmount");
      expect(effects.toss[1]?.body).toHaveProperty("cancelReason");
      // 확정 RPC 와 권한 부여는 부르지 않는다(취소된 주문을 되살리지 않는다).
      expect(effects.updates).toEqual([]);
      // 대장(REV-04)의 결제사 거래번호는 취소 항목의 transactionKey 라 마지막 취소 항목을 따로 넘긴다.
      expect(effects.rpcs).toEqual([
        { name: "fn_late_cancel_blocked", args: { p_order_id: ORDER_ID } },
        {
          name: "fn_record_auto_cancel",
          args: {
            p_order_id: ORDER_ID,
            p_paid_at: done.approvedAt,
            p_method: "카드",
            p_cancel: cancelEntry,
            p_auto_cancel: {
              at: "2026-12-07T00:00:00.000Z",
              reason: `approval_${approvalStatus}`,
              toss: canceled,
            },
          },
        },
      ]);
    },
  );

  test("가상계좌 입금이 닫힌 주문에 오면 토스 취소를 부르지 않고 계좌 없는 시스템 환불 신청을 만들고 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () => closedOrder();
    const deposited = {
      ...done,
      method: "가상계좌",
      virtualAccount: { accountNumber: "X" },
    };
    kit.toss.mockResolvedValueOnce(json(200, deposited));
    kit.state.rpc.fn_open_auto_cancel_refund = () => ({
      data: { id: 43 },
      error: null,
    });

    const actual = await send(kit);

    // 입금 뒤 취소에는 환불계좌가 있어야 해서(토스 결제 취소 문서, read 2026-12-07) 학부모가 마이페이지에서 계좌를 넣은 뒤 관리자가 처리한다.
    expect(actual).toEqual({
      status: 200,
      body: { status: "canceled", lateDepositRefund: true },
    });
    const effects = effectsOf(kit);
    expect(effects.toss.map((call) => call.method)).toEqual(["GET"]);
    expect(effects.updates).toEqual([]);
    expect(effects.rpcs).toEqual([
      {
        name: "fn_open_auto_cancel_refund",
        args: {
          p_order_id: ORDER_ID,
          p_kind: "virtual_account_deposit",
          p_paid_at: done.approvedAt,
          p_method: "가상계좌",
          p_payment_key: PAYMENT_KEY,
          p_failure: {
            at: "2026-12-07T00:00:00.000Z",
            reason: "virtual_account_deposit",
            tossCode: null,
            virtualAccount: { accountNumber: "X" },
          },
        },
      },
    ]);
  });

  // 첫 자동 취소 실패 뒤 관리자가 토스 거절을 기록하고 현금으로 돌려준 주문에 웹훅이 다시 오면 토스 취소를 내보내지 않는다(카드 이중 환불 방지).
  test("이미 현금으로 돌려준 시스템 환불 신청이 있으면 토스 취소를 내보내지 않고 재시도 없이 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () => closedOrder();
    kit.toss.mockResolvedValueOnce(json(200, done));
    kit.state.rpc.fn_late_cancel_blocked = () => ({ data: true, error: null });

    const actual = await send(kit);

    expect(actual).toEqual({
      status: 200,
      body: { ignored: true, reason: "refund_already_handled" },
    });
    const effects = effectsOf(kit);
    expect(effects.toss.map((call) => call.method)).toEqual(["GET"]);
    expect(effects.rpcs).toEqual([
      { name: "fn_late_cancel_blocked", args: { p_order_id: ORDER_ID } },
    ]);
  });

  test("시스템 환불 신청을 열다 열린 신청 유일 인덱스(23505)에 걸리면 주문 id 를 담은 오류 로그를 남기고 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () => closedOrder();
    kit.toss.mockResolvedValueOnce(json(200, { ...done, paymentKey: "" }));
    kit.state.rpc.fn_open_auto_cancel_refund = () => ({
      data: null,
      error: { code: "23505", message: "duplicate key" },
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const actual = await send(kit);

    expect(actual.status).toBe(200);
    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining("refund_requests_open_order_uniq"),
      ORDER_ID,
    );
    logged.mockRestore();
  });

  test("자동 취소를 기록한 주문에 DONE 이 다시 오면 다시 취소하지 않고 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () =>
      closedOrder({
        raw: { auto_cancel: { at: "2026-12-06T23:55:00.000Z" } },
      });
    kit.toss.mockResolvedValueOnce(json(200, done));

    const actual = await send(kit);

    expect(actual.status).toBe(200);
    const effects = effectsOf(kit);
    expect(effects.toss.map((call) => call.method)).toEqual(["GET"]);
    expect(effects.updates).toEqual([]);
  });

  test("아직 응답 전(requested)인 주문은 자동 취소하지 않는다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () =>
      closedOrder({ status: "pending", approval_status: "requested" });
    kit.toss.mockResolvedValueOnce(json(200, done));

    const actual = await send(kit);

    expect(actual).toEqual({
      status: 200,
      body: { ignored: true, reason: "approval_not_approved" },
    });
    expect(effectsOf(kit).toss.map((call) => call.method)).toEqual(["GET"]);
  });

  test("토스 취소가 실패하고 다시 조회해도 취소 전이면 실패 기록과 시스템 환불 신청을 한 RPC 로 남기고 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () => closedOrder();
    kit.toss
      .mockResolvedValueOnce(json(200, done))
      .mockResolvedValueOnce(
        json(500, { code: "COMMON_ERROR", message: "일시적인 오류" }),
      )
      .mockResolvedValueOnce(json(200, done));
    kit.state.rpc.fn_open_auto_cancel_refund = () => ({
      data: { id: 41 },
      error: null,
    });

    const actual = await send(kit);

    // 인증 없는 엔드포인트라 토스의 오류 문구와 코드는 바디에 싣지 않는다. 200 이라 토스가 재전송하지 않고 관리자가 환불처리로 마친다.
    expect(actual).toEqual({
      status: 200,
      body: { status: "canceled", autoCancelFailed: true },
    });
    const effects = effectsOf(kit);
    expect(effects.toss.map((call) => [call.method, call.url])).toEqual([
      ["GET", `https://api.tosspayments.com/v1/payments/orders/${ORDER_ID}`],
      ["POST", CANCEL_URL],
      ["GET", `https://api.tosspayments.com/v1/payments/orders/${ORDER_ID}`],
    ]);
    expect(effects.updates).toEqual([]);
    expect(effects.rpcs).toEqual([
      { name: "fn_late_cancel_blocked", args: { p_order_id: ORDER_ID } },
      {
        name: "fn_open_auto_cancel_refund",
        args: {
          p_order_id: ORDER_ID,
          p_kind: "card_cancel_failed",
          p_paid_at: done.approvedAt,
          p_method: "카드",
          p_payment_key: PAYMENT_KEY,
          p_failure: {
            at: "2026-12-07T00:00:00.000Z",
            reason: "toss_cancel_failed",
            tossCode: "COMMON_ERROR",
          },
        },
      },
    ]);
  });

  test("토스 조회에 paymentKey 가 없으면 취소를 부르지 않고 시스템 환불 신청을 만들고 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () => closedOrder();
    kit.toss.mockResolvedValueOnce(json(200, { ...done, paymentKey: "" }));
    kit.state.rpc.fn_open_auto_cancel_refund = () => ({
      data: { id: 41 },
      error: null,
    });

    const actual = await send(kit);

    expect(actual).toEqual({
      status: 200,
      body: { status: "canceled", autoCancelFailed: true },
    });
    const effects = effectsOf(kit);
    expect(effects.toss.map((call) => call.method)).toEqual(["GET"]);
    expect(effects.updates).toEqual([]);
    expect(effects.rpcs.map((call) => call.args)).toEqual([
      expect.objectContaining({
        p_kind: "card_cancel_failed",
        p_payment_key: null,
        p_failure: {
          at: "2026-12-07T00:00:00.000Z",
          reason: "payment_key_missing",
          tossCode: null,
        },
      }),
    ]);
  });

  test.each([
    ["ALREADY_CANCELED_PAYMENT", "이미 취소된 결제 입니다."],
    ["NOT_CANCELABLE_PAYMENT", "취소 할 수 없는 결제 입니다."],
  ])(
    "토스 취소가 %s 로 거절돼도 다시 조회해 CANCELED 면 성공으로 기록하고 200 이다",
    async (code, message) => {
      const kit = newKit();
      kit.state.rows.orders = () => closedOrder();
      const cancelEntry = { transactionKey: "tx_2", cancelAmount: 10000 };
      const recheck = { ...done, status: "CANCELED", cancels: [cancelEntry] };
      kit.toss
        .mockResolvedValueOnce(json(200, done))
        .mockResolvedValueOnce(json(400, { code, message }))
        .mockResolvedValueOnce(json(200, recheck));
      kit.state.rpc.fn_record_auto_cancel = () => ({
        data: { id: 42 },
        error: null,
      });

      const actual = await send(kit);

      expect(actual).toEqual({
        status: 200,
        body: { status: "canceled", autoCanceled: true },
      });
      const effects = effectsOf(kit);
      expect(effects.toss.map((call) => call.method)).toEqual([
        "GET",
        "POST",
        "GET",
      ]);
      expect(effects.rpcs.map((call) => call.name)).toEqual([
        "fn_late_cancel_blocked",
        "fn_record_auto_cancel",
      ]);
      expect(effects.rpcs[1]?.args).toMatchObject({
        p_cancel: cancelEntry,
        p_auto_cancel: { reason: "approval_rejected", toss: recheck },
      });
    },
  );

  test("취소 뒤 재전송에 토스 조회가 CANCELED 면 다시 취소하지 않고 기록을 덮지 않는다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () =>
      closedOrder({ raw: { auto_cancel: { at: "2026-12-06T23:55:00.000Z" } } });
    kit.toss.mockResolvedValueOnce(
      json(200, { ...done, status: "CANCELED", cancels: [{}] }),
    );
    kit.state.rpc.fn_revoke_program_access_for_order = () => ({
      data: { ok: true, revoked: [], skipped: [] },
      error: null,
    });

    const actual = await send(kit);

    expect(actual.status).toBe(200);
    const effects = effectsOf(kit);
    expect(effects.toss.map((call) => call.method)).toEqual(["GET"]);
    expect(effects.updates).toEqual([]);
    expect(effects.rpcs.map((call) => call.name)).not.toContain(
      "fn_finalize_paid_order",
    );
  });
});

// 반려, 대체로 닫힌 주문에 발급된 가상계좌는 입금 전에 토스에서 취소해 반납한다(사용자 결정 2026-12-07).
// 토스 결제 취소 문서(read 2026-12-07): 입금 전에는 "일반 결제와 똑같이 취소하세요. refundReceiveAccount 파라미터를 추가할 필요 없습니다."
describe("닫힌 주문에 온 입금 대기는 가상계좌를 취소한다", () => {
  const ORDER_ID = "order_1";
  const PAYMENT_KEY = "pay_key_va";
  const CANCEL_URL = `https://api.tosspayments.com/v1/payments/${PAYMENT_KEY}/cancel`;
  const waiting = {
    status: "WAITING_FOR_DEPOSIT",
    paymentKey: PAYMENT_KEY,
    method: "가상계좌",
    virtualAccount: { accountNumber: "X" },
  };
  const closedOrder = (raw: Record<string, unknown> = { kept: true }) => ({
    id: ORDER_ID,
    user_id: "parent-1",
    status: "canceled",
    approval_status: "superseded",
    paid_at: null,
    raw,
  });

  async function send(kit: PaymentKit) {
    applyEnv(kit);
    return requestScenario(app, "/api/toss-webhook", {
      name: "va-cancel",
      body: { orderId: ORDER_ID },
      setup: () => {},
      headers: FROM_TOSS,
    });
  }

  test("토스에 전액 취소를 보내고 주문 raw 에 남기며 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () => closedOrder();
    const canceled = { status: "CANCELED", paymentKey: PAYMENT_KEY };
    kit.toss
      .mockResolvedValueOnce(json(200, waiting))
      .mockResolvedValueOnce(json(200, canceled));

    const actual = await send(kit);

    expect(actual).toEqual({
      status: 200,
      body: { status: "canceled", virtualAccountCanceled: true },
    });
    const effects = effectsOf(kit);
    expect(effects.toss[1]).toMatchObject({
      method: "POST",
      url: CANCEL_URL,
      headers: { "Idempotency-Key": `va-cancel-${ORDER_ID}` },
    });
    expect(effects.toss[1]?.body).not.toHaveProperty("cancelAmount");
    expect(effects.toss[1]?.body).not.toHaveProperty("refundReceiveAccount");
    expect(effects.updates).toEqual([
      {
        table: "orders",
        filters: { id: ORDER_ID },
        values: {
          raw: {
            kept: true,
            virtual_account_cancel: {
              at: "2026-12-07T00:00:00.000Z",
              toss: canceled,
            },
          },
        },
      },
    ]);
    expect(effects.rpcs).toEqual([]);
  });

  test("취소가 실패하면 환불 신청 없이 주문 raw 에 실패만 남기고 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () => closedOrder();
    kit.toss
      .mockResolvedValueOnce(json(200, waiting))
      .mockResolvedValueOnce(
        json(500, { code: "COMMON_ERROR", message: "일시적인 오류" }),
      );

    const actual = await send(kit);

    expect(actual).toEqual({
      status: 200,
      body: { status: "canceled", virtualAccountCancelFailed: true },
    });
    const effects = effectsOf(kit);
    expect(effects.rpcs).toEqual([]);
    expect(effects.updates).toEqual([
      {
        table: "orders",
        filters: { id: ORDER_ID },
        values: {
          raw: {
            kept: true,
            virtual_account_cancel_error: {
              at: "2026-12-07T00:00:00.000Z",
              tossCode: "COMMON_ERROR",
            },
          },
        },
      },
    ]);
  });

  test("이미 취소를 기록한 주문은 다시 취소하지 않고 200 이다", async () => {
    const kit = newKit();
    kit.state.rows.orders = () =>
      closedOrder({ virtual_account_cancel: { at: "x" } });
    kit.toss.mockResolvedValueOnce(json(200, waiting));

    const actual = await send(kit);

    expect(actual).toEqual({
      status: 200,
      body: { status: "canceled", unchanged: true },
    });
    expect(effectsOf(kit).toss.map((call) => call.method)).toEqual(["GET"]);
    expect(effectsOf(kit).updates).toEqual([]);
  });
});
