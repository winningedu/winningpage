// POST /api/request-enrollment (Hono). 이전 핸들러와 같은 상태, 같은 DB 쓰기, RPC 인자를 내는지 시나리오 표로 본다.
// 이전 결과는 apps/api/_lib/payment/recorded/request-enrollment.json, 이전 바디에서 새 바디로 가는 매핑은 apps/api/_lib/payment/requestEnrollment.scenarios.testkit.ts 의 next 표다(브라우저 작업이 읽는다).
// Hono 규칙이 강제하는 차이:
//   1. 인증이 상품 검사보다 먼저다. 이전은 상품이 없으면(400) 토큰 검사 전에 끝났고 401 문구가 둘(로그인 필요, 만료)이었다. 이제 토큰이 없거나 틀리면 항상 401 "로그인이 필요합니다." 다.
//   2. 오류 바디가 { error } 에서 problem 으로 바뀐다(code 는 packages/shared/payment/request-enrollment.ts).
//      no_linked_parent, duplicate_open_request, addon_requires_live_grant 는 이전 바디에 한국어 문구가 없어 새 문장을 쓴다. 브라우저는 error 문자열이 아니라 code 로 가른다.
//   3. Idempotency-Key 헤더가 없으면 400, 같은 키 재요청은 첫 응답을 돌려주고 주문을 다시 만들지 않으며, 처리 중이면 409, 다른 본문이면 422 다.
//   4. 405 에 Allow 헤더가 붙는다. items 가 배열이 아니면 400 VALIDATION_FAILED 다(이전은 상품 없음 400).
//   5. 성공 바디는 이전과 같다.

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
} from "#api/_lib/payment/paymentParity.testkit.js";
import { requestEnrollmentScenarios } from "#api/_lib/payment/requestEnrollment.scenarios.testkit.js";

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

// (1)-2, (2)-1: 만 14세 이상 학생은 학부모 연결 없이 본인이 사서 낸다. 나이 확인의 정본은 fn_request_enrollment(WC044)다.
describe("학생 본인 결제 주문(selfPurchase)", () => {
  const self = requestEnrollmentScenarios.find(
    (scenario) =>
      scenario.name === "수량을 생략하면 1 이고 금액은 서버가 다시 계산한다",
  );
  if (!self) throw new Error("기준 시나리오가 없다");
  const scenario = {
    ...self,
    body: { items: [{ id: "p1" }], selfPurchase: true },
  };

  test("학부모 연결을 읽지 않고 학부모 없는 주문을 만든다", async () => {
    const kit = newKit();
    scenario.setup(kit);
    applyEnv(kit);
    kit.state.rows.parent_child_links = () => null;
    const actual = await requestScenario(
      app,
      "/api/request-enrollment",
      scenario,
    );
    expect(actual.status).toBe(200);
    expect(actual.body).toMatchObject({ parentName: null });
    expect(kit.state.reads.map((r) => r.table)).not.toContain(
      "parent_child_links",
    );
    expect(
      kit.rpcCalls.find((call) => call.name === "fn_request_enrollment")?.args,
    ).toMatchObject({
      p_student_profile_id: "student-1",
      p_parent_profile_id: null,
    });
  });

  test("X-Time-Zone 이 없으면 400 TIME_ZONE_REQUIRED 이고 주문을 만들지 않는다", async () => {
    const kit = newKit();
    scenario.setup(kit);
    applyEnv(kit);
    const actual = await requestScenario(app, "/api/request-enrollment", {
      ...scenario,
      headers: { "x-time-zone": "" },
    });
    expect(actual.status).toBe(400);
    expect(actual.body).toMatchObject({ code: "TIME_ZONE_REQUIRED" });
    expect(kit.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_request_enrollment",
    );
  });

  test("만 14세 미만이거나 생년월일이 없으면 403 STUDENT_AGE_NOT_ELIGIBLE", async () => {
    const kit = newKit();
    scenario.setup(kit);
    applyEnv(kit);
    kit.state.rpc.fn_request_enrollment = () => ({
      data: null,
      error: { code: "WC044", message: "x" },
    });
    const actual = await requestScenario(
      app,
      "/api/request-enrollment",
      scenario,
    );
    expect(actual.status).toBe(403);
    expect(actual.body).toMatchObject({ code: "STUDENT_AGE_NOT_ELIGIBLE" });
  });
});
