// POST /api/complete-refund (Hono). 이전 핸들러와 같은 상태, 같은 DB 쓰기와 토스 호출을 내는지 시나리오 표로 본다.
// 이전 결과는 apps/api/_lib/payment/recorded/complete-refund.json 에 있다. 이전 바디가 이미 problem 이라 매핑은 같다.
// 다른 점(Hono 규칙이 강제): Idempotency-Key 없으면 400, 405 에 Allow 헤더, 같은 키 재요청은 저장한 응답을 돌려준다.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { completeRefundScenarios } from "#api/_lib/payment/completeRefund.scenarios.testkit.js";
import {
  assertUniqueNames,
  createPaymentKit,
  effectsOf,
  expectParity,
  PAYMENT_ENV,
  type PaymentKit,
  type Recorded,
  requestScenario,
  timeoutError,
} from "#api/_lib/payment/paymentParity.testkit.js";

const requestAccount = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/payment/payerNotice.js", () => ({
  requestRefundAccount: requestAccount,
}));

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
vi.mock("@supabase/supabase-js", () => ({
  createClient: (
    url: string,
    key: string,
    options: { global: { headers: { Authorization: string } } },
  ) => {
    const rpcs: { name: string; args: Record<string, unknown> }[] = [];
    hoisted.current.userClients.push({
      url,
      key,
      token: options.global.headers.Authorization,
      rpcs,
    });
    return {
      rpc: (name: string, args: Record<string, unknown>) => {
        rpcs.push({ name, args });
        return hoisted.userRpc(name, args);
      },
    };
  },
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { payment } from "#api/_routes/payment/app.js";

const app = createRootApp().route("/api", payment);
const recorded = JSON.parse(
  readFileSync(
    new URL(
      "../../_lib/payment/recorded/complete-refund.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Record<string, Recorded>;

function newKit(): PaymentKit {
  hoisted.toss.mockReset();
  hoisted.userRpc.mockReset();
  requestAccount.mockReset();
  const kit = createPaymentKit(hoisted.toss, hoisted.userRpc);
  kit.state.rpc.fn_idempotency_claim = () => ({
    data: { state: "claimed" },
    error: null,
  });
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
    assertUniqueNames(completeRefundScenarios);
  });

  test.each(completeRefundScenarios.map((s) => [s.name, s] as const))(
    "%s",
    async (_name, scenario) => {
      const kit = newKit();
      scenario.setup(kit);
      applyEnv(kit);
      const actual = await requestScenario(
        app,
        "/api/complete-refund",
        scenario,
      );
      expectParity(scenario, recorded[scenario.name], actual, effectsOf(kit));
    },
  );
});

describe("Hono 규칙이 강제하는 차이", () => {
  const first = completeRefundScenarios.find(
    (scenario) => scenario.name === "문자열 id 도 받는다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  test("Idempotency-Key 가 없으면 400 IDEMPOTENCY_KEY_REQUIRED 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/complete-refund", {
      ...first,
      headers: { "idempotency-key": "" },
    });
    expect(actual.status).toBe(400);
    expect(actual.body).toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED" });
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("끝난 키는 저장한 응답을 돌려주고 토스를 다시 부르지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    kit.state.rpc.fn_idempotency_claim = () => ({
      data: { state: "done", status: 200, body: { refund: { id: 7 } } },
      error: null,
    });
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual).toEqual({ status: 200, body: { refund: { id: 7 } } });
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("같은 키가 처리 중이면 409, 다른 본문이면 422 이고 토스를 부르지 않는다", async () => {
    for (const [state, status, code] of [
      ["in_flight", 409, "IDEMPOTENCY_KEY_IN_FLIGHT"],
      ["mismatch", 422, "IDEMPOTENCY_KEY_MISMATCH"],
    ] as const) {
      const kit = newKit();
      first.setup(kit);
      applyEnv(kit);
      kit.state.rpc.fn_idempotency_claim = () => ({
        data: { state },
        error: null,
      });
      const actual = await requestScenario(app, "/api/complete-refund", first);
      expect(actual.status).toBe(status);
      expect(actual.body).toMatchObject({ code });
    }
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("토큰이 없으면 401 이고 DB 를 읽지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/complete-refund", {
      ...first,
      headers: { authorization: "" },
    });
    expect(actual.status).toBe(401);
    expect(kit.state.reads.map((r) => r.table)).not.toContain(
      "refund_requests",
    );
  });

  test("가상계좌 취소를 토스가 INVALID_REFUND_ACCOUNT_INFO 로 거절하면 422 REFUND_ACCOUNT_MISMATCH 이고 완료로 바꾸지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    kit.state.rows.refund_requests = () => ({
      id: 7,
      order_id: "o1",
      amount: 5000,
      reason: "단순 변심",
      status: "approved",
      approval_status: "approved",
      refund_bank: "신한",
      refund_account: "110123456789",
      refund_holder: "김학부모",
    });
    kit.state.rows.orders = () => ({
      id: "o1",
      payment_key: "pk1",
      raw: { virtualAccount: { bank: "신한" } },
    });
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(new Response(JSON.stringify({ cancels: [] })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "INVALID_REFUND_ACCOUNT_INFO",
            message: "환불 계좌 정보가 일치하지 않습니다.",
          }),
          { status: 400 },
        ),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(422);
    expect(actual.body).toMatchObject({
      code: "REFUND_ACCOUNT_MISMATCH",
      tossCode: "INVALID_REFUND_ACCOUNT_INFO",
    });
    expect(hoisted.userRpc).not.toHaveBeenCalled();
  });

  test("학부모 명의 계좌 신청은 토스를 부르기 전에 409 REFUND_PARENT_ACCOUNT 로 막고 현금 환급으로 안내한다", async () => {
    const kit = newKit();
    first.setup(kit);
    const row = kit.state.rows.refund_requests;
    kit.state.rows.refund_requests = (...args: unknown[]) => ({
      ...(row as (...a: unknown[]) => Record<string, unknown>)(...args),
      account_parent_named: true,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "REFUND_PARENT_ACCOUNT" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(hoisted.userRpc).not.toHaveBeenCalled();
  });

  test("토스 취소 뒤 DB 가 학부모 명의 계좌 카드 완료를 WC156 으로 막으면 한국어 안내를 싣는다(토스 취소는 다시 보내지 않았다)", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    hoisted.toss.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "DONE",
          cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] 단순 변심" }],
        }),
      ),
    );
    hoisted.userRpc.mockResolvedValue({
      data: null,
      error: { code: "WC156", message: "parent_named_account_cash_only" },
    });
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "WC156" });
    expect(JSON.stringify(actual.body)).toContain(
      "학부모 명의 계좌로 받는 환불 신청입니다. 현금 환급으로 처리해 주세요.",
    );
    expect(hoisted.toss).toHaveBeenCalledTimes(1);
  });

  // 시스템 환불은 결제수단과 상관없이 토스 취소로 돌려주고 현금 환급은 토스가 더는 취소할 수 없다고 답한 뒤에만 한다(사용자 결정 2026-12-07).
  // 그 답을 refund_requests.card_cancel_refused_at 에 남겨 fn_start_cash_refund 가 현금 환급을 허용하게 한다.
  test.each(["EXCEED_MAX_REFUND_DUE", "NOT_CANCELABLE_PAYMENT"])(
    "토스가 %s 로 취소를 거절하고 조회가 취소 전이면 취소 불가 시각을 남기고 409 CARD_CANCEL_UNAVAILABLE 이다",
    async (tossCode) => {
      const kit = newKit();
      first.setup(kit);
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ status: "DONE", cancels: [] })),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: tossCode, message: "x" }), {
            status: 403,
          }),
        );
      const actual = await requestScenario(app, "/api/complete-refund", first);
      expect(actual.status).toBe(409);
      expect(actual.body).toMatchObject({
        code: "CARD_CANCEL_UNAVAILABLE",
        tossCode,
      });
      expect(otherUpdates(kit)).toEqual([
        {
          table: "refund_requests",
          // 기준 시나리오는 문자열 id 를 보낸다(toss_cancel 저장과 같은 값을 쓴다).
          filters: { id: "7" },
          values: { card_cancel_refused_at: "2026-12-07T00:00:00.000Z" },
        },
      ]);
      expect(hoisted.userRpc).not.toHaveBeenCalled();
    },
  );

  // 자동 취소 실패 시스템 신청의 가상계좌 환불(REV-02#1). 계좌가 결제자 명의면 토스에 보내고, 토스가 계좌를 거절하면 그 답을 남겨 현금 환급으로 넘긴다.
  // 보낸 금액(card_sent_amount) 기록을 뺀 쓰기. 보낸 금액은 아래 따로 본다.
  const otherUpdates = (kit: PaymentKit) =>
    kit.state.updates.filter((u) => !("card_sent_amount" in u.values));

  const systemVirtualAccount = (kit: PaymentKit) => {
    first.setup(kit);
    kit.state.rows.refund_requests = () => ({
      id: 7,
      order_id: "o1",
      amount: 5000,
      reason: "자동 취소 실패",
      status: "approved",
      approval_status: "approved",
      refund_bank: "88",
      refund_account: "110123456789",
      refund_holder: "김학부모",
      account_parent_named: false,
      created_by_system: true,
    });
    kit.state.rows.orders = () => ({
      id: "o1",
      payment_key: "pk1",
      amount: 5000,
      raw: { virtualAccount: { bank: "88" } },
    });
  };

  // 학부모 명의 계좌로 받는 건은 자동 취소 실패 신청도 결제사 취소가 아니라 현금 환급으로만 처리한다(REV-02#1, REV-01-2#7, #8).
  test("학부모 명의 계좌의 시스템 신청도 토스를 부르기 전에 409 REFUND_PARENT_ACCOUNT 로 막는다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    const row = kit.state.rows.refund_requests as () => Record<string, unknown>;
    kit.state.rows.refund_requests = () => ({
      ...row(),
      account_parent_named: true,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "REFUND_PARENT_ACCOUNT" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(hoisted.userRpc).not.toHaveBeenCalled();
  });

  test("시스템 신청은 환불계좌를 실어 토스 취소를 보낸다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] x" }],
          }),
        ),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(200);
    const body = JSON.parse(String(hoisted.toss.mock.calls[1]?.[1]?.body));
    expect(body.refundReceiveAccount).toEqual({
      bank: "88",
      accountNumber: "110123456789",
      holderName: "김학부모",
    });
  });

  // 시스템 신청은 늘 결제 전액을 돌려준다(캐논 결정 2026-12-07). 금액이 주문 금액과 다르면 토스를 부르기 전에 막는다.
  test("시스템 신청의 금액이 주문 금액과 다르면 409 SYSTEM_REFUND_AMOUNT_FIXED 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    kit.state.rows.orders = () => ({
      id: "o1",
      payment_key: "pk1",
      amount: 8000,
      raw: { virtualAccount: { bank: "88" } },
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "SYSTEM_REFUND_AMOUNT_FIXED" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(hoisted.userRpc).not.toHaveBeenCalled();
  });

  // 고객이 낸 신청의 계좌 거절도 남겨야 결제한 사람이 마이페이지에서 다시 넣을 수 있다(REV-02-1#2.8). 몇 번째 거절인지도 함께 센다.
  // 토스는 같은 Idempotency-Key 에 첫 응답을 15일간 그대로 돌려주므로, 계좌를 거절당한 뒤 다시 보내는 취소는 새 키를 써야 한다.
  test("계좌를 거절당한 적이 있는 신청은 거절 횟수를 붙인 멱등 키로 취소를 보낸다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    const row = kit.state.rows.refund_requests as () => Record<string, unknown>;
    kit.state.rows.refund_requests = () => ({
      ...row(),
      refund_account_rejections: 1,
    });
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] x" }],
          }),
        ),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(200);
    expect(hoisted.toss.mock.calls[1]?.[1]?.headers).toMatchObject({
      "Idempotency-Key": "refund-request-7-1",
    });
  });

  // 관리자가 신청에서 연 창에서 결제한 사람에게 다시 받은 계좌를 넣는다(REV-02-1#2.8). 저장한 뒤 그 계좌로 취소를 보낸다.
  const directAccount = {
    ...first,
    body: {
      refundRequestId: 7,
      account: { bank: "04", account: "999-888-777", holder: " 박결제 " },
    },
  };

  test("직접 받은 계좌를 보내면 신청에 저장한 뒤 그 계좌로 토스 취소를 보낸다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    applyEnv(kit);
    hoisted.userRpc.mockImplementation(async (name: string) =>
      name === "fn_set_system_refund_account"
        ? {
            data: {
              refund_bank: "04",
              refund_account: "999888777",
              refund_holder: "박결제",
              account_parent_named: false,
            },
            error: null,
          }
        : { data: {}, error: null },
    );
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] x" }],
          }),
        ),
      );
    const actual = await requestScenario(
      app,
      "/api/complete-refund",
      directAccount,
    );
    expect(actual.status).toBe(200);
    expect(kit.userClients[0]?.rpcs[0]).toEqual({
      name: "fn_set_system_refund_account",
      args: {
        p_refund_request_id: 7,
        p_refund_bank: "04",
        p_refund_account: "999-888-777",
        p_refund_holder: "박결제",
      },
    });
    const sent = JSON.parse(String(hoisted.toss.mock.calls[1]?.[1]?.body));
    expect(sent.refundReceiveAccount).toEqual({
      bank: "04",
      accountNumber: "999888777",
      holderName: "박결제",
    });
  });

  test("계좌를 넣을 수 없는 신청이면 409 WC134 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    applyEnv(kit);
    hoisted.userRpc.mockResolvedValue({
      data: null,
      error: { code: "WC134", message: "refund_account_not_settable" },
    });
    const actual = await requestScenario(
      app,
      "/api/complete-refund",
      directAccount,
    );
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({
      code: "WC134",
      detail: "이 신청에는 환불계좌를 넣을 수 없습니다. 창을 다시 열어 주세요.",
    });
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("토스가 고객 신청의 환불계좌를 거절하면 거절 시각과 횟수를 남긴다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    const row = kit.state.rows.refund_requests as () => Record<string, unknown>;
    kit.state.rows.refund_requests = () => ({
      ...row(),
      created_by_system: false,
      refund_account_rejections: 1,
    });
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: "INVALID_REFUND_ACCOUNT_INFO", message: "x" }),
          { status: 400 },
        ),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(422);
    expect(otherUpdates(kit)).toEqual([
      {
        table: "refund_requests",
        filters: { id: "7" },
        values: {
          refund_account_rejected_at: "2026-12-07T00:00:00.000Z",
          refund_account_rejections: 2,
        },
      },
    ]);
  });

  test("토스가 고객이 넣은 계좌를 거절하면 결제한 사람에게 환불 계좌 입력 요청을 거절 시각 키로 보낸다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: "INVALID_REFUND_ACCOUNT_INFO", message: "x" }),
          { status: 400 },
        ),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(422);
    expect(requestAccount).toHaveBeenCalledTimes(1);
    expect(requestAccount).toHaveBeenCalledWith(expect.anything(), {
      orderId: expect.any(String),
      amount: expect.any(Number),
      reason: "toss_rejected",
      dedupeKey: expect.stringMatching(
        /^refundAccountRequest:.+:rejected:2026-12-07T00:00:00\.000Z$/,
      ),
    });
  });

  test("토스 거절이 아닌 실패에는 환불 계좌 입력 요청을 보내지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "PROVIDER_ERROR", message: "x" }), {
          status: 500,
        }),
      );
    await requestScenario(app, "/api/complete-refund", first);
    expect(requestAccount).not.toHaveBeenCalled();
  });

  test("토스가 시스템 신청의 환불계좌를 거절하면 취소 불가 시각을 남긴다", async () => {
    const kit = newKit();
    systemVirtualAccount(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: "INVALID_REFUND_ACCOUNT_INFO", message: "x" }),
          { status: 400 },
        ),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(422);
    expect(actual.body).toMatchObject({ code: "REFUND_ACCOUNT_MISMATCH" });
    expect(otherUpdates(kit)).toEqual([
      {
        table: "refund_requests",
        filters: { id: "7" },
        values: {
          card_cancel_refused_at: "2026-12-07T00:00:00.000Z",
          refund_account_rejected_at: "2026-12-07T00:00:00.000Z",
          refund_account_rejections: 1,
        },
      },
    ]);
  });

  // 취소 불가 판정은 취소 호출 전 조회가 아니라 거절 뒤 다시 조회한 상태로 한다(그 사이 다른 경로가 취소했을 수 있다, toss-webhook 과 같은 방식).
  test("거절 뒤 다시 조회해 취소 전일 때만 취소 불가 시각을 남긴다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: "NOT_CANCELABLE_PAYMENT", message: "x" }),
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.body).toMatchObject({ code: "CARD_CANCEL_UNAVAILABLE" });
    expect(hoisted.toss).toHaveBeenCalledTimes(3);
    expect(hoisted.toss.mock.calls[2]?.[1]).not.toHaveProperty("method");
    expect(otherUpdates(kit)).toEqual([
      {
        table: "refund_requests",
        filters: { id: "7" },
        values: { card_cancel_refused_at: "2026-12-07T00:00:00.000Z" },
      },
    ]);
  });

  test("거절 뒤 다시 조회한 결제에 이 환불 건의 취소가 있으면 남기지 않고 완료 처리로 맞춘다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const mine = { cancelAmount: 5000, cancelReason: "[rr:7] 단순 변심" };
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ code: "NOT_CANCELABLE_PAYMENT", message: "x" }),
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "CANCELED", cancels: [mine] })),
      );
    const actual = await requestScenario(app, "/api/complete-refund", first);
    expect(actual.status).toBe(200);
    expect(otherUpdates(kit)).toEqual([
      {
        table: "refund_requests",
        filters: { id: "7" },
        values: { toss_cancel: mine },
      },
    ]);
    expect(hoisted.userRpc).toHaveBeenCalledWith(
      "fn_complete_refund",
      expect.anything(),
    );
  });

  test.each(["CANCELED", "PARTIAL_CANCELED"])(
    "거절 뒤 다시 조회한 결제가 %s 이고 이 건의 취소가 없으면 남기지 않는다",
    async (status) => {
      const kit = newKit();
      first.setup(kit);
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ status: "DONE", cancels: [] })),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ code: "NOT_CANCELABLE_PAYMENT", message: "x" }),
            { status: 403 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              status,
              cancels: [{ cancelAmount: 1000, cancelReason: "[rr:9] 남의 것" }],
            }),
          ),
        );
      const actual = await requestScenario(app, "/api/complete-refund", first);
      expect(actual.body).toMatchObject({ code: "TOSS_CANCEL_FAILED" });
      expect(otherUpdates(kit)).toEqual([]);
    },
  );

  // 환불 금액 조정(REV-01-2#5): 창에서 정한 금액과 사유를 신청에 먼저 남기고 그 금액으로 토스 취소를 보낸다.
  const adjusted = {
    ...first,
    body: { refundRequestId: 7, amount: 4000, adjustReason: " 일부 이용 " },
  };
  const approvedCard = (kit: PaymentKit) => {
    first.setup(kit);
    kit.state.rows.refund_requests = () => ({
      id: 7,
      order_id: "o1",
      amount: 5000,
      quoted_amount: null,
      reason: "단순 변심",
      status: "approved",
      approval_status: "approved",
    });
    kit.state.rows.orders = () => ({
      id: "o1",
      payment_key: "pk1",
      amount: 5000,
      raw: {},
    });
  };
  const tossAccepts = (amount: number) =>
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "DONE", cancels: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cancels: [{ cancelAmount: amount, cancelReason: "[rr:7] x" }],
          }),
        ),
      );

  test("조정한 금액을 신청에 남긴 뒤 그 금액과 새 멱등 키로 토스 취소를 보낸다", async () => {
    const kit = newKit();
    approvedCard(kit);
    applyEnv(kit);
    tossAccepts(4000);
    const actual = await requestScenario(app, "/api/complete-refund", adjusted);
    expect(actual.status).toBe(200);
    expect(kit.userClients[0]?.rpcs[0]).toEqual({
      name: "fn_set_refund_amount",
      args: {
        p_refund_request_id: 7,
        p_amount: 4000,
        p_reason: "일부 이용",
        p_card: true,
      },
    });
    const [, post] = hoisted.toss.mock.calls[1] ?? [];
    expect(JSON.parse(String(post?.body)).cancelAmount).toBe(4000);
    expect(post?.headers).toMatchObject({
      "Idempotency-Key": "refund-request-7-a4000",
    });
  });

  test("기준액 그대로면 사유 없이 남기고 멱등 키를 바꾸지 않는다", async () => {
    const kit = newKit();
    approvedCard(kit);
    applyEnv(kit);
    tossAccepts(5000);
    const actual = await requestScenario(app, "/api/complete-refund", {
      ...first,
      body: { refundRequestId: 7, amount: 5000 },
    });
    expect(actual.status).toBe(200);
    expect(kit.userClients[0]?.rpcs[0]?.args).toEqual({
      p_refund_request_id: 7,
      p_amount: 5000,
      p_card: true,
    });
    expect(hoisted.toss.mock.calls[1]?.[1]?.headers).toMatchObject({
      "Idempotency-Key": "refund-request-7",
    });
  });

  // 결제사에서 취소할 수 있는 금액까지 줄인 값은 사유가 없어도 받도록 그 상한을 함수에 알려 준다(REV-01-2#4).
  test("새 취소 앞에서는 결제사의 취소 가능 금액을 금액 함수에 넘긴다", async () => {
    const kit = newKit();
    approvedCard(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: "DONE", cancels: [], balanceAmount: 4000 }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cancels: [{ cancelAmount: 4000, cancelReason: "[rr:7] x" }],
          }),
        ),
      );

    const actual = await requestScenario(app, "/api/complete-refund", {
      ...first,
      body: { refundRequestId: 7, amount: 4000 },
    });

    expect(actual.status).toBe(200);
    expect(kit.userClients[0]?.rpcs[0]?.args).toEqual({
      p_refund_request_id: 7,
      p_amount: 4000,
      p_card: true,
      p_provider_cap: 4000,
    });
  });

  test.each([
    ["WC165", "기준 환불액과 다르게 조정하는 경우 조정 사유를 입력해주세요."],
    [
      "WC144",
      "다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
    ],
    [
      "WC166",
      "이미 결제사에 보낸 금액이 있어 다른 금액으로 바꿀 수 없습니다. 창을 다시 열어 주세요.",
    ],
  ])(
    "금액 함수가 %s 를 던지면 409 이고 토스 취소를 보내지 않는다",
    async (code, detail) => {
      const kit = newKit();
      approvedCard(kit);
      applyEnv(kit);
      tossAccepts(4000);
      hoisted.userRpc.mockResolvedValue({
        data: null,
        error: { code, message: "x" },
      });
      const actual = await requestScenario(
        app,
        "/api/complete-refund",
        adjusted,
      );
      expect(actual.status).toBe(409);
      expect(actual.body).toMatchObject({ code, detail });
      expect(hoisted.toss).toHaveBeenCalledTimes(1);
    },
  );

  // 결제사가 확정 거절하면 돈이 안 움직였으므로 금액을 다시 고칠 수 있게 보낸 금액을 비운다. 처리 중(409)과 5xx 는 결과를 모르므로 남긴다.
  test.each([
    [400, [{ card_sent_amount: null }]],
    [403, [{ card_sent_amount: null }]],
    [409, []],
    [429, []],
    [500, []],
  ])(
    "토스 취소가 %i 로 실패하면 보낸 금액 기록은 %j 이다",
    async (status, values) => {
      const kit = newKit();
      approvedCard(kit);
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ status: "DONE", cancels: [] })),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "X", message: "x" }), { status }),
        );
      const actual = await requestScenario(
        app,
        "/api/complete-refund",
        adjusted,
      );
      expect(actual.status).toBeGreaterThanOrEqual(400);
      expect(kit.state.updates.map((u) => u.values)).toEqual(values);
    },
  );

  test("이 신청의 토스 취소가 다른 금액으로 이미 있으면 409 이고 금액을 바꾸지 않는다", async () => {
    const kit = newKit();
    approvedCard(kit);
    applyEnv(kit);
    hoisted.toss.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "PARTIAL_CANCELED",
          cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] 단순 변심" }],
        }),
      ),
    );
    const actual = await requestScenario(app, "/api/complete-refund", adjusted);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "WC166" });
    expect(hoisted.userRpc).not.toHaveBeenCalled();
  });

  // 결과를 모르는 취소가 남아 있는 동안 현금 환급이 열리지 않도록(WC167) 금액 없이 보내는 취소도 토스를 부르기 전에 보낸 금액을 남긴다.
  const noAmount = { ...first, body: { refundRequestId: 7 } };
  const lookupEmpty = () =>
    new Response(JSON.stringify({ status: "DONE", cancels: [] }));
  const tossError = (status: number, code: string) =>
    new Response(JSON.stringify({ code, message: "x" }), { status });
  const sentValues = (kit: PaymentKit) =>
    kit.state.updates
      .map((u) => u.values)
      .filter((values) => "card_sent_amount" in values);

  test("금액 없이 보내는 카드 취소도 토스 취소 전에 보낸 금액을 남긴다", async () => {
    const kit = newKit();
    approvedCard(kit);
    applyEnv(kit);
    let beforePost: unknown[] = [];
    hoisted.toss
      .mockResolvedValueOnce(lookupEmpty())
      .mockImplementationOnce(async () => {
        beforePost = sentValues(kit);
        return new Response(
          JSON.stringify({
            cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] x" }],
          }),
        );
      });

    const actual = await requestScenario(app, "/api/complete-refund", noAmount);

    expect(actual.status).toBe(200);
    expect(beforePost).toEqual([{ card_sent_amount: 5000 }]);
  });

  test.each([
    ["500", () => tossError(500, "COMMON_ERROR"), [{ card_sent_amount: 5000 }]],
    ["409", () => tossError(409, "X"), [{ card_sent_amount: 5000 }]],
    ["429", () => tossError(429, "X"), [{ card_sent_amount: 5000 }]],
    [
      "400",
      () => tossError(400, "X"),
      [{ card_sent_amount: 5000 }, { card_sent_amount: null }],
    ],
    [
      "계좌 거절",
      () => tossError(400, "INVALID_REFUND_ACCOUNT_INFO"),
      [{ card_sent_amount: 5000 }, { card_sent_amount: null }],
    ],
  ])(
    "금액 없이 보낸 취소가 %s 로 끝날 때 보낸 금액 기록",
    async (_name, reply, values) => {
      const kit = newKit();
      approvedCard(kit);
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(lookupEmpty())
        .mockResolvedValueOnce(reply());

      await requestScenario(app, "/api/complete-refund", noAmount);

      expect(sentValues(kit)).toEqual(values);
    },
  );

  test("취소 불가 답 뒤의 재조회가 실패하면 결과를 모르므로 보낸 금액을 남긴다", async () => {
    const kit = newKit();
    approvedCard(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(lookupEmpty())
      .mockResolvedValueOnce(tossError(403, "NOT_CANCELABLE_PAYMENT"))
      .mockResolvedValueOnce(tossError(500, "COMMON_ERROR"));

    await requestScenario(app, "/api/complete-refund", noAmount);

    expect(sentValues(kit)).toEqual([{ card_sent_amount: 5000 }]);
  });

  test("보낸 금액을 남길 때 신청이 이미 처리됐으면 409 이고 토스 취소를 보내지 않는다", async () => {
    const kit = newKit();
    approvedCard(kit);
    const row = kit.state.rows.refund_requests as () => unknown;
    kit.state.rows.refund_requests = (filters) =>
      filters?.status ? null : row();
    applyEnv(kit);
    hoisted.toss.mockResolvedValueOnce(lookupEmpty());

    const actual = await requestScenario(app, "/api/complete-refund", noAmount);

    expect(actual.status).toBe(409);
    expect(hoisted.toss).toHaveBeenCalledTimes(1);
  });

  test("보낼 계좌가 없어 토스를 부르지 않는 가상계좌 환불은 보낸 금액을 남기지 않는다", async () => {
    const kit = newKit();
    approvedCard(kit);
    kit.state.rows.orders = () => ({
      id: "o1",
      payment_key: "pk1",
      amount: 5000,
      raw: { virtualAccount: { bank: "88" } },
    });
    applyEnv(kit);
    hoisted.toss.mockResolvedValueOnce(lookupEmpty());

    const actual = await requestScenario(app, "/api/complete-refund", adjusted);

    expect(actual.status).toBe(422);
    expect(hoisted.userRpc).not.toHaveBeenCalled();
    expect(kit.state.updates).toEqual([]);
  });

  // 결과를 모르는 취소의 복구 경로: 카드 환불을 다시 누르면 결제 조회가 기취소를 찾거나, 같은 멱등 키로 다시 보내 확정 결과를 받는다.
  test.each([
    [
      "타임아웃 뒤 취소가 이미 나가 있으면 그 취소로 완료한다",
      [{ cancelAmount: 5000, cancelReason: "[rr:7] 단순 변심" }],
      1,
    ],
    ["타임아웃 뒤 취소가 없으면 같은 멱등 키로 다시 보내 완료한다", [], 2],
  ])("%s", async (_name, cancels, expectedPosts) => {
    const kit = newKit();
    approvedCard(kit);
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(lookupEmpty())
      .mockRejectedValueOnce(timeoutError());
    const lost = await requestScenario(app, "/api/complete-refund", noAmount);
    expect(lost.status).toBeGreaterThanOrEqual(500);

    hoisted.toss.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: "DONE", cancels })),
    );
    hoisted.toss.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          cancels: [{ cancelAmount: 5000, cancelReason: "[rr:7] x" }],
        }),
      ),
    );
    const retried = await requestScenario(
      app,
      "/api/complete-refund",
      noAmount,
    );

    expect(retried.status).toBe(200);
    const posts = hoisted.toss.mock.calls.filter(
      ([, init]) => init?.method === "POST",
    );
    expect(posts).toHaveLength(expectedPosts);
    for (const [, init] of posts) {
      expect(init.headers["Idempotency-Key"]).toBe("refund-request-7");
    }
    expect(kit.userClients.at(-1)?.rpcs.at(-1)?.name).toBe(
      "fn_complete_refund",
    );
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const kit = newKit();
    applyEnv(kit);
    const response = await app.request("/api/complete-refund", {
      method: "GET",
      headers: { authorization: "Bearer token" },
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});

describe("토스 호출 옵션", () => {
  test("토스 호출은 프록시 없이 60초 타임아웃으로 나간다", async () => {
    const scenario = completeRefundScenarios.find(
      (s) =>
        s.name ===
        "새 취소는 환불 건 고정 Idempotency-Key 와 태그 사유로 나간다",
    );
    if (!scenario) throw new Error("기준 시나리오가 없다");
    const kit = newKit();
    scenario.setup(kit);
    applyEnv(kit);
    await requestScenario(app, "/api/complete-refund", scenario);
    expect(hoisted.toss).toHaveBeenCalled();
    for (const [, init] of hoisted.toss.mock.calls) {
      expect(init).toMatchObject({ direct: true, timeoutMs: 60_000 });
    }
  });
});
