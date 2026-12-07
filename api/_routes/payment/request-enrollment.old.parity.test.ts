// 이전 request-enrollment 핸들러의 실행 결과가 기록(recorded/request-enrollment.json)과 같은지 본다. 기록은 새 Hono 라우트 테스트가 읽는다.
// 이전 핸들러를 지울 때 이 파일도 함께 지운다. 기록 파일은 남는다.

import { readFileSync } from "node:fs";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  assertUniqueNames,
  callOldHandler,
  createPaymentKit,
  effectsOf,
  normalize,
  PAYMENT_ENV,
  type PaymentKit,
  type Recorded,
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

import handler from "../request-enrollment.js";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T00:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("이전 request-enrollment 의 시나리오별 결과를 기록한다", async () => {
  assertUniqueNames(requestEnrollmentScenarios);
  const recorded: Record<string, Recorded> = {};
  for (const scenario of requestEnrollmentScenarios) {
    hoisted.toss.mockReset();
    hoisted.userRpc.mockReset();
    const kit = createPaymentKit(hoisted.toss, hoisted.userRpc);
    hoisted.current = kit;
    scenario.setup(kit);
    for (const [key, value] of Object.entries({ ...PAYMENT_ENV, ...kit.env })) {
      vi.stubEnv(key, value);
    }
    const result = await callOldHandler(
      handler as unknown as (
        req: VercelRequest,
        res: VercelResponse,
      ) => Promise<void>,
      scenario,
    );
    recorded[scenario.name] = normalize({
      status: result.status,
      body: result.body,
      effects: effectsOf(kit),
    });
  }
  const file = readFileSync(
    new URL(
      "../../_lib/payment/recorded/request-enrollment.json",
      import.meta.url,
    ),
    "utf8",
  );
  expect(recorded).toEqual(JSON.parse(file));
});
