// 토스 승인과 주문 재조회가 타임아웃으로 끊길 때의 계약. 라우트가 이미 쓰는
// 실패 경로(catch, 500)를 그대로 타고, 주문은 pending 으로 남아야 한다.

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  callHandler,
  createFakeAdmin,
  createKitState,
  type KitState,
} from "../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  toss: vi.fn(),
}));

vi.mock("../_lib/outbound.js", () => ({
  outboundFetch: (...args: unknown[]) => kit.toss(...args),
}));
vi.mock("../_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import handler from "./confirm-payment.js";

const post = () =>
  callHandler(
    handler as unknown as (
      req: VercelRequest,
      res: VercelResponse,
    ) => Promise<void>,
    { paymentKey: "pk", orderId: "order_1", amount: 9000 },
  );

const timeout = () => new DOMException("timeout", "TimeoutError");

beforeEach(() => {
  vi.stubEnv("TOSS_SECRET_KEY", "test_sk");
  vi.spyOn(console, "error").mockImplementation(() => {});
  kit.toss.mockReset();
  kit.state = createKitState();
  kit.state.rows.orders = () => ({
    id: "order_1",
    user_id: "student-1",
    parent_profile_id: "parent-1",
    amount: 9000,
    status: "pending",
    approval_status: "approved",
    payment_key: null,
    paid_at: null,
    raw: null,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("토스 호출은 프록시 없이 60초 타임아웃으로 나간다", async () => {
  kit.toss.mockResolvedValue(
    new Response(JSON.stringify({ code: "REJECT", message: "x" }), {
      status: 400,
    }),
  );

  await post();

  expect(kit.toss).toHaveBeenCalledTimes(1);
  expect(kit.toss.mock.calls[0]?.[1]).toMatchObject({
    direct: true,
    timeoutMs: 60_000,
  });
});

test("승인 호출이 타임아웃되면 500 이고 주문은 pending 으로 남는다", async () => {
  kit.toss.mockRejectedValueOnce(timeout());

  const r = await post();

  expect(r.status).toBe(500);
  expect(r.body).toMatchObject({ error: expect.any(String) });
  expect(kit.state.updates).toEqual([]);
});

test("이미 처리된 결제의 재조회가 타임아웃되면 500 이고 주문은 pending 으로 남는다", async () => {
  kit.toss
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "ALREADY_PROCESSED_PAYMENT" }), {
        status: 400,
      }),
    )
    .mockRejectedValueOnce(timeout());

  const r = await post();

  expect(r.status).toBe(500);
  expect(kit.toss).toHaveBeenCalledTimes(2);
  expect(kit.state.updates).toEqual([]);
});
