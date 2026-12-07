// POST /api/toss-webhook (Hono). 이전 핸들러와 같은 상태, 같은 DB 쓰기, RPC, 토스 조회를 내는지 시나리오 표로 본다.
// 이전 결과는 api/_lib/payment/recorded/toss-webhook.json 에 있고, 바디가 바뀌는 곳은 시나리오의 next 표가 정한다.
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
  PAYMENT_ENV,
  type PaymentKit,
  type Recorded,
  requestScenario,
} from "../../_lib/payment/paymentParity.testkit.js";
import { tossWebhookScenarios } from "../../_lib/payment/tossWebhook.scenarios.testkit.js";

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
