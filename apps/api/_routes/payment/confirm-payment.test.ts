// POST /api/confirm-payment (Hono). 이전 핸들러와 같은 상태, 같은 DB 쓰기, RPC, 토스 호출을 내는지 시나리오 표로 본다.
// 이전 결과는 apps/api/_lib/payment/recorded/confirm-payment.json, 이전 바디에서 새 바디로 가는 매핑은 apps/api/_lib/payment/confirmPayment.scenarios.testkit.ts 의 next 표다(브라우저 작업이 읽는다).
// Hono 규칙이 강제하는 차이:
//   1. 오류 바디가 { error } 에서 problem 으로 바뀐다(code 는 packages/shared/payment/confirm-payment.ts). 문구는 그대로다.
//      이전 바디의 status(주문 상태)는 problem 의 status 와 겹쳐 orderStatus 로, 토스 재조회 상태는 tossStatus, 토스 오류 코드는 tossCode 로 싣는다.
//   2. 성공 바디는 이전과 같다(토스 응답에 access 를 얹음). 이전에도 최상위 ok 필드는 없었다.
//   3. 로그인이 승인 호출 전에 필수다(user 미들웨어). 토큰이 없거나 잘못되면 401 이고 DB 와 토스를 부르지 않는다. 이전은 새 승인에 로그인을 요구하지 않았다.
//      재요청 경로의 소유자 확인은 로그인 사용자 id 와 주문 user_id 비교이고, 소유자가 아니면 access 에 not_order_owner 가 실리는 것은 같다.
//   4. Idempotency-Key 헤더가 없으면 400, 같은 키 재요청은 첫 응답을 돌려주고 토스를 다시 부르지 않으며, 처리 중이면 409, 다른 본문이면 422 다. 5xx 도 24시간 저장되므로 사용자가 다시 시도하려면 새 키가 필요하다.
//   5. 405 에 Allow 헤더가 붙는다. 본문 모양이 틀리면(문자열이 아닌 id 등) 400 VALIDATION_FAILED 다.
//   6. 처리하지 못한 예외의 500 바디는 예외 원문 대신 고정 문구다. 서버 설정 오류는 공통 500 문구다.
//   7. (2단계, 학생 결제) X-Time-Zone 이 없으면 400 TIME_ZONE_REQUIRED 이고, 있으면 토스 승인 전에 결제자 profiles.time_zone 을 덮어쓴다(이전 기록에 없는 profiles 쓰기 한 번). 이전 기록과 비교할 때는 이 쓰기만 뺀다.
//   8. (2단계) 승인 방식이 동의만 함인 주문은 학생만, 그 밖의 주문은 학생이 아닌 사람만 결제한다(403 PAYER_MISMATCH). 동의만 함 주문과 학부모 결제 주문은 학부모 연결이 해제됐으면 409 PARENT_LINK_REMOVED 다. 학생이 만 14세 미만이거나 생년월일이 없으면(fn_student_can_pay_alone) 403 STUDENT_AGE_NOT_ELIGIBLE 이다. 모두 토스 호출 전이다.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { confirmPaymentScenarios } from "#api/_lib/payment/confirmPayment.scenarios.testkit.js";
import {
  assertUniqueNames,
  createPaymentKit,
  effectsOf,
  expectParity,
  PAYMENT_ENV,
  PAYMENT_TEST_TIME_ZONE,
  type PaymentKit,
  type Recorded,
  requestScenario,
} from "#api/_lib/payment/paymentParity.testkit.js";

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
    new URL(
      "../../_lib/payment/recorded/confirm-payment.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Record<string, Recorded>;

function newKit(): PaymentKit {
  hoisted.toss.mockReset();
  hoisted.userRpc.mockReset();
  const kit = createPaymentKit(hoisted.toss, hoisted.userRpc);
  kit.state.rpc.fn_idempotency_claim = () => ({
    data: { state: "claimed" },
    error: null,
  });
  // 학부모 결제 주문은 승인 때 연결을 다시 본다. 기록된 시나리오의 주문은 연결이 살아 있는 쌍 주문이다.
  kit.state.rpc.fn_is_linked_pair = () => ({ data: true, error: null });
  hoisted.current = kit;
  return kit;
}

// 결제 때 시간대 저장과 결제 시작 표시(새 동작)가 낸 profiles 쓰기와 RPC 는 이전 기록에 없다. 이전 기록과 같은 효과인지 볼 때만 뺀다(각각 아래 describe 가 따로 본다).
const ORDER_PAYMENT_RPCS = [
  "fn_claim_order_payment",
  "fn_release_order_payment",
  "fn_is_linked_pair",
];
function withoutTimeZoneWrite(effects: ReturnType<typeof effectsOf>) {
  return {
    ...effects,
    updates: effects.updates.filter((update) => update.table !== "profiles"),
    rpcs: effects.rpcs.filter((rpc) => !ORDER_PAYMENT_RPCS.includes(rpc.name)),
  };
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
    assertUniqueNames(confirmPaymentScenarios);
  });

  test.each(confirmPaymentScenarios.map((s) => [s.name, s] as const))(
    "%s",
    async (_name, scenario) => {
      const kit = newKit();
      scenario.setup(kit);
      applyEnv(kit);
      const actual = await requestScenario(
        app,
        "/api/confirm-payment",
        scenario,
      );
      expectParity(
        scenario,
        recorded[scenario.name],
        actual,
        withoutTimeZoneWrite(effectsOf(kit)),
      );
    },
  );
});

describe("Hono 규칙이 강제하는 차이", () => {
  const first = confirmPaymentScenarios.find(
    (scenario) =>
      scenario.name ===
      "카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  test("Idempotency-Key 가 없으면 400 IDEMPOTENCY_KEY_REQUIRED 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", {
      ...first,
      headers: { "idempotency-key": "" },
    });
    expect(actual.status).toBe(400);
    expect(actual.body).toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED" });
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_finalize_paid_order",
    );
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("끝난 키는 저장한 응답을 돌려주고 토스를 다시 부르지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    kit.state.rpc.fn_idempotency_claim = () => ({
      data: { state: "done", status: 200, body: { status: "DONE" } },
      error: null,
    });
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual).toEqual({ status: 200, body: { status: "DONE" } });
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_finalize_paid_order",
    );
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("같은 키가 처리 중이면 409, 다른 본문이면 422 이고 토스를 부르지 않는다", async () => {
    let lastKit = newKit();
    for (const [state, status, code] of [
      ["in_flight", 409, "IDEMPOTENCY_KEY_IN_FLIGHT"],
      ["mismatch", 422, "IDEMPOTENCY_KEY_MISMATCH"],
    ] as const) {
      const kit = newKit();
      lastKit = kit;
      first.setup(kit);
      applyEnv(kit);
      kit.state.rpc.fn_idempotency_claim = () => ({
        data: { state },
        error: null,
      });
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(status);
      expect(actual.body).toMatchObject({ code });
    }
    expect(lastKit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_finalize_paid_order",
    );
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("토큰이 없으면 401 이고 DB 를 읽지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", {
      ...first,
      headers: { authorization: "" },
    });
    expect(actual.status).toBe(401);
    expect(kit.state.reads.map((r) => r.table)).not.toContain("orders");
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const kit = newKit();
    applyEnv(kit);
    const response = await app.request("/api/confirm-payment", {
      method: "GET",
      headers: { authorization: "Bearer token" },
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});

describe("토스 호출 옵션", () => {
  test("토스 호출은 프록시 없이 60초 타임아웃으로 나간다", async () => {
    const scenario = confirmPaymentScenarios.find(
      (s) =>
        s.name === "카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
    );
    if (!scenario) throw new Error("기준 시나리오가 없다");
    const kit = newKit();
    scenario.setup(kit);
    applyEnv(kit);
    await requestScenario(app, "/api/confirm-payment", scenario);
    expect(hoisted.toss).toHaveBeenCalled();
    for (const [, init] of hoisted.toss.mock.calls) {
      expect(init).toMatchObject({ direct: true, timeoutMs: 60_000 });
    }
  });
});

// 결제 때 시간대 저장. 근거 docs/현황/2026-12-03-전수조사.md "결제 때 시간대 저장": "모든 상품 결제에서 브라우저 시간대를 받아 결제한 사람의 profiles.time_zone에 저장하고, 받지 못하면 결제를 막는다."
describe("결제 때 시간대 저장", () => {
  const first = confirmPaymentScenarios.find(
    (scenario) =>
      scenario.name ===
      "카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  test("X-Time-Zone 이 없으면 400 TIME_ZONE_REQUIRED 이고 토스도 확정도 부르지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", {
      ...first,
      headers: { "x-time-zone": "" },
    });
    expect(actual.status).toBe(400);
    expect(actual.body).toMatchObject({ code: "TIME_ZONE_REQUIRED" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_finalize_paid_order",
    );
    expect(kit.state.updates).toEqual([]);
  });

  test("주문이 없으면 profiles.time_zone 을 쓰지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    kit.state.rows.orders = () => null;
    applyEnv(kit);
    await requestScenario(app, "/api/confirm-payment", first);
    expect(
      kit.state.updates.filter((update) => update.table === "profiles"),
    ).toEqual([]);
  });

  test("결제자 profiles.time_zone 을 토스 승인 전에 헤더 값으로 덮어쓴다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    let writesBeforeToss = -1;
    hoisted.toss.mockImplementation(async () => {
      writesBeforeToss = kit.state.updates.length;
      return new Response(
        JSON.stringify({ status: "DONE", method: "카드", orderId: "order_1" }),
        { status: 200 },
      );
    });
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(writesBeforeToss).toBe(1);
    expect(kit.state.updates[0]).toMatchObject({
      table: "profiles",
      values: { time_zone: PAYMENT_TEST_TIME_ZONE },
      filters: { id: "student-1" },
    });
  });
});

// 테스트 키(test_ 로 시작)로 승인한 주문은 확정과 같은 트랜잭션에서 is_test_payment 로 표시한다.
// 스쿨멘토 운영은 라이브 키를 붙이기 전까지 테스트 키라, 서버 설정(test_payments_sandbox)이 켜져 있으면 이 표시가 이용권과 매출을 막는다.
describe("테스트 키 결제 표시", () => {
  const first = confirmPaymentScenarios.find(
    (scenario) =>
      scenario.name ===
      "카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  function finalizeArgs(kit: PaymentKit) {
    const call = kit.rpcCalls.find(
      (rpc) => rpc.name === "fn_finalize_paid_order",
    );
    if (!call) throw new Error("확정 RPC 가 불리지 않았다");
    return call.args as Record<string, unknown>;
  }

  test("test_ 로 시작하는 시크릿 키면 확정 RPC 에 p_is_test_payment=true 를 넘긴다", async () => {
    const kit = newKit();
    first.setup(kit);
    kit.env.TOSS_SECRET_KEY = "test_sk_sandbox";
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(finalizeArgs(kit).p_is_test_payment).toBe(true);
  });

  test("라이브 키면 표시를 넘기지 않아 기존 호출과 같다", async () => {
    const kit = newKit();
    first.setup(kit);
    kit.env.TOSS_SECRET_KEY = "live_sk_real";
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(finalizeArgs(kit)).not.toHaveProperty("p_is_test_payment");
  });
});

// 학생 결제. 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (마): "\"동의만 함\" 주문은 학생만 결제한다. ... 서버는 결제 승인 때 결제자를 승인 방식과 맞춰 본다. ... 결제 승인 때 학부모 연결이 해제됐으면 결제를 막는다."
describe("학생 결제는 승인 방식과 결제자를 맞춰 본다", () => {
  const first = confirmPaymentScenarios.find(
    (scenario) =>
      scenario.name ===
      "카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  const setupOrder = (
    kit: PaymentKit,
    payer: string,
    over: Record<string, unknown>,
  ) => {
    first.setup(kit);
    kit.state.user = { id: payer, email: "p@example.com" } as never;
    kit.state.rows.orders = () => ({
      id: "order_1",
      user_id: "student-1",
      student_profile_id: "student-1",
      parent_profile_id: "parent-1",
      approval_method: "consent_only",
      amount: 9000,
      status: "pending",
      approval_status: "approved",
      payment_key: null,
      paid_at: null,
      raw: null,
      ...over,
    });
    kit.state.rpc.fn_is_linked_pair = () => ({ data: true, error: null });
    kit.state.rpc.fn_student_can_pay_alone = () => ({
      data: true,
      error: null,
    });
  };

  const finalized = (kit: PaymentKit) =>
    kit.rpcCalls.some((call) => call.name === "fn_finalize_paid_order");

  test("동의만 한 주문을 학생이 결제하면 승인한다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", {});
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(finalized(kit)).toBe(true);
  });

  test("동의만 한 주문을 학부모가 결제하려 하면 403 PAYER_MISMATCH 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", {});
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({ code: "PAYER_MISMATCH" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(finalized(kit)).toBe(false);
  });

  test("학부모 결제 주문을 학생이 결제하려 하면 403 PAYER_MISMATCH 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", {
      approval_method: "parent_pays",
      user_id: "parent-1",
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({ code: "PAYER_MISMATCH" });
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("학부모 연결이 해제됐으면 409 PARENT_LINK_REMOVED 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", {});
    kit.state.rpc.fn_is_linked_pair = () => ({ data: false, error: null });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "PARENT_LINK_REMOVED" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(finalized(kit)).toBe(false);
  });

  test("학부모 결제 주문도 승인 때 학부모 연결이 해제됐으면 409 PARENT_LINK_REMOVED 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", {
      approval_method: "parent_pays",
      user_id: "parent-1",
    });
    kit.state.rpc.fn_is_linked_pair = () => ({ data: false, error: null });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "PARENT_LINK_REMOVED" });
    expect(
      kit.rpcCalls.find((call) => call.name === "fn_is_linked_pair")?.args,
    ).toEqual({ p_a: "student-1", p_b: "parent-1" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(finalized(kit)).toBe(false);
  });

  test("학부모 결제 주문은 연결이 살아 있으면 승인한다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", {
      approval_method: "parent_pays",
      user_id: "parent-1",
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(finalized(kit)).toBe(true);
  });

  test("만 14세 미만이거나 생년월일이 없는 학생(DB 확인이 false)이면 403 STUDENT_AGE_NOT_ELIGIBLE 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", {});
    kit.state.rpc.fn_student_can_pay_alone = () => ({
      data: false,
      error: null,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({
      code: "STUDENT_AGE_NOT_ELIGIBLE",
      detail:
        "만 14세 미만이거나 생년월일이 없는 학생은 본인 명의로 결제할 수 없어요.",
    });
    expect(
      kit.rpcCalls.find((call) => call.name === "fn_student_can_pay_alone")
        ?.args,
    ).toEqual({ p_student_id: "student-1" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(finalized(kit)).toBe(false);
    expect(
      kit.rpcCalls.some((call) => call.name === "fn_claim_order_payment"),
    ).toBe(false);
  });

  test("나이 확인 RPC 가 실패하면 결제를 막고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", {});
    kit.state.rpc.fn_student_can_pay_alone = () => ({
      data: null,
      error: new Error("rpc down"),
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(500);
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  // (1)-2 학생 본인 주문: 학부모가 없다. (2)-1 나이 확인은 그대로 건다.
  const selfOrder = { approval_method: "self", parent_profile_id: null };

  test("본인 결제 주문은 학부모 연결 없이 학생 결제를 승인한다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", selfOrder);
    kit.state.rpc.fn_is_linked_pair = () => ({ data: false, error: null });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(finalized(kit)).toBe(true);
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_is_linked_pair",
    );
  });

  test("본인 결제 주문도 만 14세 확인에 걸리면 403 STUDENT_AGE_NOT_ELIGIBLE 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", selfOrder);
    kit.state.rpc.fn_student_can_pay_alone = () => ({
      data: false,
      error: null,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({ code: "STUDENT_AGE_NOT_ELIGIBLE" });
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  // 학부모 직접 결제: 학부모가 본인 명의로 사는 본인 주문(학생 자리에 학부모)은 만 14세 확인을 걸지 않는다.
  const parentSelfOrder = {
    approval_method: "self",
    parent_profile_id: null,
    user_id: "parent-1",
    student_profile_id: "parent-1",
  };

  test("학부모 본인 구매 주문은 나이를 확인하지 않고 학부모 결제를 승인한다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", parentSelfOrder);
    kit.state.rows.profiles = () => ({ member_type: "parent" });
    kit.state.rpc.fn_student_can_pay_alone = () => ({
      data: false,
      error: null,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(finalized(kit)).toBe(true);
    expect(
      kit.rpcCalls.some((call) => call.name === "fn_student_can_pay_alone"),
    ).toBe(false);
  });

  test("본인 결제 주문의 결제자가 학생이면 member_type 이 학생이라 나이 확인에 걸린다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", selfOrder);
    kit.state.rows.profiles = () => ({ member_type: "student" });
    kit.state.rpc.fn_student_can_pay_alone = () => ({
      data: false,
      error: null,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({ code: "STUDENT_AGE_NOT_ELIGIBLE" });
  });

  test("결제자의 member_type 을 읽지 못하면 결제를 막고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", parentSelfOrder);
    kit.selectErrors.profiles = { message: "db" };
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(500);
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("본인 결제 주문을 다른 사람이 결제하려 하면 403 PAYER_MISMATCH 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", selfOrder);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({ code: "PAYER_MISMATCH" });
    expect(hoisted.toss).not.toHaveBeenCalled();
  });

  test("학부모 결제 주문은 나이를 확인하지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", {
      approval_method: "parent_pays",
      user_id: "parent-1",
    });
    applyEnv(kit);
    await requestScenario(app, "/api/confirm-payment", first);
    expect(
      kit.rpcCalls.some((call) => call.name === "fn_student_can_pay_alone"),
    ).toBe(false);
  });

  test("학부모 결제 주문은 주문의 결제자(user_id)인 학부모만 결제한다", async () => {
    const kit = newKit();
    setupOrder(kit, "parent-1", {
      approval_method: "parent_pays",
      user_id: "parent-1",
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(finalized(kit)).toBe(true);
  });

  test("학부모 결제 주문을 결제자가 아닌 다른 사람이 결제하려 하면 403 PAYER_MISMATCH 이고 토스를 부르지 않는다", async () => {
    const kit = newKit();
    setupOrder(kit, "other-1", {
      approval_method: "parent_pays",
      user_id: "parent-1",
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({ code: "PAYER_MISMATCH" });
    expect(hoisted.toss).not.toHaveBeenCalled();
    expect(kit.state.updates).toEqual([]);
  });

  test("결제창이 열린 동안 학부모가 반려했으면 토스를 부르지 않고 409 ORDER_NOT_APPROVED 로 반려를 알린다", async () => {
    const kit = newKit();
    setupOrder(kit, "student-1", { approval_status: "rejected" });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({
      code: "ORDER_NOT_APPROVED",
      approvalStatus: "rejected",
      detail: "학부모가 결제 요청을 반려해 결제하지 못했습니다.",
    });
    expect(hoisted.toss).not.toHaveBeenCalled();
  });
});

// 학생이 결제를 시작하면 학부모는 더는 반려할 수 없다(사용자 결정 2026-12-07). 토스 호출 전에 주문을 잠그고 결제 시작 표시를 남긴다.
describe("토스 호출 전에 주문을 잡는다", () => {
  const first = confirmPaymentScenarios.find(
    (scenario) =>
      scenario.name ===
      "카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  const STARTED_AT = "2026-12-07T00:00:00.000Z";
  const claimed = () => ({
    data: { ok: true, started_at: STARTED_AT },
    error: null,
  });
  const names = (kit: PaymentKit) => kit.rpcCalls.map((call) => call.name);

  test("토스 승인을 부르기 전에 fn_claim_order_payment 를 결제자 id 와 함께 부른다", async () => {
    const kit = newKit();
    first.setup(kit);
    kit.state.rpc.fn_claim_order_payment = claimed;
    applyEnv(kit);
    let rpcsBeforeToss: string[] = [];
    hoisted.toss.mockImplementation(async () => {
      rpcsBeforeToss = names(kit);
      return new Response(
        JSON.stringify({ status: "DONE", method: "카드", orderId: "order_1" }),
        { status: 200 },
      );
    });
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(200);
    expect(rpcsBeforeToss).toContain("fn_claim_order_payment");
    expect(
      kit.rpcCalls.find((call) => call.name === "fn_claim_order_payment")?.args,
    ).toEqual({ p_order_id: "order_1", p_payer: "student-1" });
  });

  test.each([
    [
      "학부모가 반려한 주문",
      { reason: "not_approved", approval_status: "rejected" },
      409,
      "ORDER_NOT_APPROVED",
    ],
    [
      "학부모 승인 전인 주문",
      { reason: "not_approved", approval_status: "requested" },
      409,
      "ORDER_NOT_APPROVED",
    ],
    ["환불된 주문", { reason: "refunded" }, 409, "ORDER_REFUNDED"],
    [
      "이미 처리된 주문",
      { reason: "already_processed", order_status: "paid" },
      409,
      "ORDER_ALREADY_PROCESSED",
    ],
    ["결제자가 아닌 사람", { reason: "payer_mismatch" }, 403, "PAYER_MISMATCH"],
    [
      "학부모 연결이 해제된 주문",
      { reason: "parent_link_removed" },
      409,
      "PARENT_LINK_REMOVED",
    ],
  ])(
    "잠근 뒤 검사에서 %s 이면 토스를 부르지 않고 같은 problem 코드로 막는다",
    async (_name, refusal, status, code) => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = () => ({
        data: { ok: false, ...refusal },
        error: null,
      });
      applyEnv(kit);
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(status);
      expect(actual.body).toMatchObject({ code });
      expect(hoisted.toss).not.toHaveBeenCalled();
      expect(names(kit)).not.toContain("fn_release_order_payment");
    },
  );

  test("학부모가 반려한 주문은 반려 문구와 승인 상태를 싣는다", async () => {
    const kit = newKit();
    first.setup(kit);
    kit.state.rpc.fn_claim_order_payment = () => ({
      data: {
        ok: false,
        reason: "not_approved",
        order_status: "pending",
        approval_status: "rejected",
      },
      error: null,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.body).toMatchObject({
      approvalStatus: "rejected",
      orderStatus: "pending",
      detail: "학부모가 결제 요청을 반려해 결제하지 못했습니다.",
    });
  });

  describe("토스 승인이 실패하면 이 요청이 남긴 표시를 지운다", () => {
    const releases = (kit: PaymentKit) =>
      kit.rpcCalls.filter((call) => call.name === "fn_release_order_payment");

    test("토스가 거절하면 같은 주문과 시작 시각으로 지우고 거절 응답은 그대로다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({ code: "REJECT_CARD_COMPANY", message: "거절" }),
            { status: 400 },
          ),
      );
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(400);
      expect(actual.body).toMatchObject({ code: "TOSS_CONFIRM_FAILED" });
      expect(releases(kit).map((call) => call.args)).toEqual([
        { p_order_id: "order_1", p_started_at: STARTED_AT },
      ]);
    });

    test("이미 처리된 결제 재조회가 취소로 확정되면 지운다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "ALREADY_PROCESSED_PAYMENT" }), {
            status: 400,
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ status: "CANCELED" }), { status: 200 }),
        );
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(409);
      expect(releases(kit)).toHaveLength(1);
    });

    test("지우기가 실패해도 원래 거절 응답을 가리지 않는다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      kit.state.rpc.fn_release_order_payment = () => ({
        data: null,
        error: { message: "db down" },
      });
      applyEnv(kit);
      hoisted.toss.mockImplementation(
        async () =>
          new Response(JSON.stringify({ code: "REJECT_CARD_COMPANY" }), {
            status: 400,
          }),
      );
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(400);
      expect(actual.body).toMatchObject({ code: "TOSS_CONFIRM_FAILED" });
    });

    test("승인에 성공하면 지우지 않는다(주문이 paid 로 넘어가면 반려는 이미 막힌다)", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(200);
      expect(releases(kit)).toEqual([]);
    });
  });

  describe("토스 결과가 불확실하면 표시를 지우지 않는다(5분 뒤 스스로 풀린다)", () => {
    const releases = (kit: PaymentKit) =>
      kit.rpcCalls.filter((call) => call.name === "fn_release_order_payment");

    test("토스 호출이 시간 초과로 끝나면 지우지 않고 오류를 그대로 올린다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss.mockRejectedValue(new Error("timeout"));
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(500);
      expect(releases(kit)).toEqual([]);
    });

    test("토스가 5xx 로 답하면 지우지 않는다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss.mockImplementation(
        async () =>
          new Response(
            JSON.stringify({ code: "FAILED_INTERNAL_SYSTEM_PROCESSING" }),
            {
              status: 500,
            },
          ),
      );
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(500);
      expect(actual.body).toMatchObject({ code: "TOSS_CONFIRM_FAILED" });
      expect(releases(kit)).toEqual([]);
    });

    test("이미 처리된 결제 재조회가 실패하면 지우지 않는다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "ALREADY_PROCESSED_PAYMENT" }), {
            status: 400,
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "NOT_FOUND_PAYMENT" }), {
            status: 404,
          }),
        );
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.body).toMatchObject({ code: "TOSS_CONFIRM_FAILED" });
      expect(releases(kit)).toEqual([]);
    });

    test("이미 처리된 결제 재조회 호출이 던지면 지우지 않는다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "ALREADY_PROCESSED_PAYMENT" }), {
            status: 400,
          }),
        )
        .mockRejectedValueOnce(new Error("network"));
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(500);
      expect(releases(kit)).toEqual([]);
    });

    test.each([
      ["ALREADY_PROCESSING_REQUEST", 400],
      ["UNAPPROVED_ORDER_ID", 400],
      ["PROVIDER_ERROR", 400],
      ["NOT_FOUND_PAYMENT_SESSION", 404],
      ["SOME_UNKNOWN_CODE", 400],
    ])(
      "허용 목록에 없는 4xx(%s)는 다른 승인이 진행 중일 수 있어 지우지 않는다",
      async (code, status) => {
        const kit = newKit();
        first.setup(kit);
        kit.state.rpc.fn_claim_order_payment = claimed;
        applyEnv(kit);
        hoisted.toss.mockImplementation(
          async () => new Response(JSON.stringify({ code }), { status }),
        );
        const actual = await requestScenario(
          app,
          "/api/confirm-payment",
          first,
        );
        expect(actual.status).toBe(status);
        expect(actual.body).toMatchObject({ code: "TOSS_CONFIRM_FAILED" });
        expect(releases(kit)).toEqual([]);
      },
    );

    test.each([
      "REJECT_CARD_COMPANY",
      "REJECT_CARD_PAYMENT",
      "INVALID_CARD_NUMBER",
      "EXCEED_MAX_PAYMENT_AMOUNT",
    ])("승인 거절이 분명한 코드(%s)는 지운다", async (code) => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss.mockImplementation(
        async () => new Response(JSON.stringify({ code }), { status: 403 }),
      );
      await requestScenario(app, "/api/confirm-payment", first);
      expect(releases(kit)).toHaveLength(1);
    });

    test("이미 처리된 결제 재조회가 PARTIAL_CANCELED 이면 승인은 됐고 돈이 남아 있어 지우지 않는다", async () => {
      const kit = newKit();
      first.setup(kit);
      kit.state.rpc.fn_claim_order_payment = claimed;
      applyEnv(kit);
      hoisted.toss
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "ALREADY_PROCESSED_PAYMENT" }), {
            status: 400,
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ status: "PARTIAL_CANCELED" }), {
            status: 200,
          }),
        );
      const actual = await requestScenario(app, "/api/confirm-payment", first);
      expect(actual.status).toBe(409);
      expect(releases(kit)).toEqual([]);
    });
  });
});

// 결제창이 열린 사이 학부모가 반려하거나 대체해 확정(fn_finalize_paid_order)이 실패한 늦은 승인은 웹훅과 같은 규칙으로 돌려준다
// (전액 자동 취소, 실패면 시스템 환불 신청, apps/api/_lib/payment/lateApproval.ts). 고객에게 토스 오류 문구와 코드는 보이지 않는다.
describe("확정 전에 닫힌 주문의 늦은 승인", () => {
  const first = confirmPaymentScenarios.find(
    (scenario) =>
      scenario.name ===
      "카드 승인 성공은 한 트랜잭션 RPC 로 확정하고 권한을 준다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  const closedAfterFinalize = (kit: PaymentKit, approvalStatus: string) => {
    first.setup(kit);
    const opened = kit.state.rows.orders;
    let reads = 0;
    kit.state.rows.orders = (filters) => {
      reads += 1;
      const row = opened?.(filters) as Record<string, unknown> | null;
      return reads === 1
        ? row
        : { ...row, status: "canceled", approval_status: approvalStatus };
    };
    kit.state.rpc.fn_finalize_paid_order = () => ({
      data: { ok: false },
      error: null,
    });
  };

  test("토스에서 전액 자동 취소하고 기록한 뒤 409 로 반려를 알린다", async () => {
    const kit = newKit();
    closedAfterFinalize(kit, "rejected");
    kit.state.rpc.fn_record_auto_cancel = () => ({ data: {}, error: null });
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "DONE",
            method: "카드",
            paymentKey: "pk_1",
            approvedAt: "2026-12-07T00:00:00Z",
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "CANCELED",
            cancels: [{ transactionKey: "tx" }],
          }),
        ),
      );
    const actual = await requestScenario(app, "/api/confirm-payment", first);

    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({
      code: "ORDER_NOT_APPROVED",
      autoCanceled: true,
    });
    const [url, init] = hoisted.toss.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://api.tosspayments.com/v1/payments/pk_1/cancel");
    expect(init.headers).toMatchObject({
      "Idempotency-Key": "auto-cancel-order_1",
    });
    expect(JSON.parse(String(init.body))).not.toHaveProperty("cancelAmount");
    expect(effectsOf(kit).rpcs.map((rpc) => rpc.name)).toContain(
      "fn_record_auto_cancel",
    );
  });

  test("자동 취소가 실패하고 다시 조회해도 취소 전이면 시스템 환불 신청을 열고 토스 사유는 싣지 않는다", async () => {
    const kit = newKit();
    closedAfterFinalize(kit, "superseded");
    kit.state.rpc.fn_open_auto_cancel_refund = () => ({
      data: {},
      error: null,
    });
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "DONE",
            method: "카드",
            paymentKey: "pk_1",
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "NOT_CANCELABLE_PAYMENT",
            message: "취소 불가",
          }),
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: "DONE" })));
    const actual = await requestScenario(app, "/api/confirm-payment", first);

    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({
      code: "ORDER_NOT_APPROVED",
      autoCanceled: false,
    });
    expect(JSON.stringify(actual.body)).not.toMatch(/NOT_CANCELABLE|취소 불가/);
    expect(effectsOf(kit).rpcs.map((rpc) => rpc.name)).toContain(
      "fn_open_auto_cancel_refund",
    );
  });

  test("이미 현금으로 돌려준 시스템 환불 신청이 있으면 토스 취소를 부르지 않고 409 로 환불 안내를 한다", async () => {
    const kit = newKit();
    closedAfterFinalize(kit, "rejected");
    kit.state.rpc.fn_late_cancel_blocked = () => ({ data: true, error: null });
    applyEnv(kit);
    hoisted.toss.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ status: "DONE", method: "카드", paymentKey: "pk_1" }),
      ),
    );
    const actual = await requestScenario(app, "/api/confirm-payment", first);

    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({
      code: "ORDER_NOT_APPROVED",
      autoCanceled: false,
    });
    expect(hoisted.toss).toHaveBeenCalledTimes(1);
  });

  test("주문이 아직 승인 상태면 기존처럼 500 이고 토스 취소를 부르지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    kit.state.rpc.fn_finalize_paid_order = () => ({
      data: { ok: false },
      error: null,
    });
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/confirm-payment", first);
    expect(actual.status).toBe(500);
    expect(actual.body).toMatchObject({ code: "PAYMENT_RECORD_FAILED" });
    expect(hoisted.toss).toHaveBeenCalledTimes(1);
  });

  // 가상계좌는 승인이 계좌 발급일 뿐 입금 전이다. 시스템 환불 신청을 열지 않고 미입금 가상계좌를 토스에서 취소한다(웹훅의 입금 대기 경로와 같다).
  test("가상계좌 발급이면 환불 신청 없이 미입금 가상계좌를 취소한다", async () => {
    const kit = newKit();
    closedAfterFinalize(kit, "rejected");
    applyEnv(kit);
    hoisted.toss
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "WAITING_FOR_DEPOSIT",
            method: "가상계좌",
            paymentKey: "pk_1",
            virtualAccount: { accountNumber: "X" },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "CANCELED" })),
      );
    const actual = await requestScenario(app, "/api/confirm-payment", first);

    expect(actual.status).toBe(409);
    expect(actual.body).toMatchObject({ code: "ORDER_NOT_APPROVED" });
    const [url, init] = hoisted.toss.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://api.tosspayments.com/v1/payments/pk_1/cancel");
    expect(init.headers).toMatchObject({
      "Idempotency-Key": "va-cancel-order_1",
    });
    expect(effectsOf(kit).rpcs.map((rpc) => rpc.name)).not.toContain(
      "fn_open_auto_cancel_refund",
    );
  });
});
