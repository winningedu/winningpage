// 이전 complete-refund 핸들러의 실행 결과가 기록(recorded/complete-refund.json)과 같은지 본다. 기록은 새 Hono 라우트 테스트가 읽는다.
// 이전 핸들러를 지울 때 이 파일도 함께 지운다. 기록 파일은 남는다.

import { readFileSync } from "node:fs";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { callHandler } from "../../_lib/console/consoleTestKit.js";
import { completeRefundScenarios } from "../../_lib/payment/completeRefund.scenarios.testkit.js";
import {
  assertUniqueNames,
  createPaymentKit,
  effectsOf,
  normalize,
  PAYMENT_ENV,
  type PaymentKit,
  type Recorded,
} from "../../_lib/payment/paymentParity.testkit.js";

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

import handler from "../complete-refund.js";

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

test("이전 complete-refund 의 시나리오별 결과를 기록한다", async () => {
  assertUniqueNames(completeRefundScenarios);
  const recorded: Record<string, Recorded> = {};
  for (const scenario of completeRefundScenarios) {
    hoisted.toss.mockReset();
    hoisted.userRpc.mockReset();
    const kit = createPaymentKit(hoisted.toss, hoisted.userRpc);
    hoisted.current = kit;
    scenario.setup(kit);
    for (const [key, value] of Object.entries({ ...PAYMENT_ENV, ...kit.env })) {
      vi.stubEnv(key, value);
    }
    const result = await callHandler(
      handler as unknown as (
        req: VercelRequest,
        res: VercelResponse,
      ) => Promise<void>,
      scenario.body,
    );
    recorded[scenario.name] = normalize({
      status: result.status,
      body: result.body,
      effects: effectsOf(kit),
    });
  }
  const file = readFileSync(
    new URL(
      "../../_lib/payment/recorded/complete-refund.json",
      import.meta.url,
    ),
    "utf8",
  );
  expect(recorded).toEqual(JSON.parse(file));
});
