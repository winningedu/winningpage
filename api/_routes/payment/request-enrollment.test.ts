// POST /api/request-enrollment (Hono). 이전 핸들러와 같은 상태, 같은 DB 쓰기와 토스 호출을 내는지 시나리오 표로 본다.
// 이전 결과는 api/_lib/payment/recorded/request-enrollment.json 에 있다. 이전 바디가 이미 problem 이라 매핑은 같다.
// 다른 점(Hono 규칙이 강제): Idempotency-Key 없으면 400, 405 에 Allow 헤더, 같은 키 재요청은 저장한 응답을 돌려준다.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  assertUniqueNames,
  createPaymentKit,
  effectsOf,
  expectParity,
  PAYMENT_ENV,
  type PaymentKit,
  type Recorded,
  requestScenario,
} from "../../_lib/payment/paymentParity.testkit.js";
import { requestEnrollmentScenarios } from "../../_lib/payment/requestEnrollment.scenarios.testkit.js";

const hoisted = vi.hoisted(() => ({
  current: null as unknown as PaymentKit,
  toss: vi.fn(),
  userRpc: vi.fn(),
}));

vi.mock("../../_lib/supabaseAdmin.js", async (importOriginal) => {
  const { recordingAdmin } = await import(
    "../../_lib/payment/paymentParity.testkit.js"
  );
  return {
    ...(await importOriginal<typeof import("../../_lib/supabaseAdmin.js")>()),
    createSupabaseAdmin: () => recordingAdmin(hoisted.current),
  };
});
vi.mock("../../_lib/outbound.js", () => ({
  outboundFetch: (...args: unknown[]) => hoisted.toss(...args),
}));

import { createRootApp } from "../../_lib/hono/root.js";
import { payment } from "./app.js";

const app = createRootApp().route("/api", payment);
const recorded = JSON.parse(
  readFileSync(
    new URL(
      "../../_lib/payment/recorded/request-enrollment.json",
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
    assertUniqueNames(requestEnrollmentScenarios);
  });

  test.each(requestEnrollmentScenarios.map((s) => [s.name, s] as const))(
    "%s",
    async (_name, scenario) => {
      const kit = newKit();
      scenario.setup(kit);
      applyEnv(kit);
      const actual = await requestScenario(
        app,
        "/api/request-enrollment",
        scenario,
      );
      expectParity(scenario, recorded[scenario.name], actual, effectsOf(kit));
    },
  );
});

describe("Hono 규칙이 강제하는 차이", () => {
  const first = requestEnrollmentScenarios.find(
    (scenario) =>
      scenario.name === "수량을 생략하면 1 이고 금액은 서버가 다시 계산한다",
  );
  if (!first) throw new Error("기준 시나리오가 없다");

  test("Idempotency-Key 가 없으면 400 IDEMPOTENCY_KEY_REQUIRED 이고 주문을 만들지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/request-enrollment", {
      ...first,
      headers: { "idempotency-key": "" },
    });
    expect(actual.status).toBe(400);
    expect(actual.body).toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED" });
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_request_enrollment",
    );
  });

  test("끝난 키는 저장한 응답을 돌려주고 주문을 다시 만들지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    kit.state.rpc.fn_idempotency_claim = () => ({
      data: { state: "done", status: 200, body: { orderId: "order_1" } },
      error: null,
    });
    const actual = await requestScenario(app, "/api/request-enrollment", first);
    expect(actual).toEqual({ status: 200, body: { orderId: "order_1" } });
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_request_enrollment",
    );
  });

  test("같은 키가 처리 중이면 409, 다른 본문이면 422 이고 주문을 만들지 않는다", async () => {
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
      const actual = await requestScenario(
        app,
        "/api/request-enrollment",
        first,
      );
      expect(actual.status).toBe(status);
      expect(actual.body).toMatchObject({ code });
    }
    expect(lastKit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_request_enrollment",
    );
  });

  test("토큰이 없으면 401 이고 DB 를 읽지 않는다", async () => {
    const kit = newKit();
    first.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/request-enrollment", {
      ...first,
      headers: { authorization: "" },
    });
    expect(actual.status).toBe(401);
    expect(kit.state.reads.map((r) => r.table)).not.toContain("products");
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    const kit = newKit();
    applyEnv(kit);
    const response = await app.request("/api/request-enrollment", {
      method: "GET",
      headers: { authorization: "Bearer token" },
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});
