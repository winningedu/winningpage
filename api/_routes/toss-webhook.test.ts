// 토스 조회가 타임아웃으로 끊길 때의 계약. 라우트가 이미 쓰는 실패 경로(catch,
// 500)를 그대로 타서 토스가 웹훅을 재전송하게 하고, 주문은 건드리지 않는다.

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
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import handler from "./toss-webhook.js";

const post = () =>
  callHandler(
    handler as unknown as (
      req: VercelRequest,
      res: VercelResponse,
    ) => Promise<void>,
    { orderId: "order_1" },
  );

beforeEach(() => {
  vi.stubEnv("TOSS_SECRET_KEY", "test_sk");
  vi.spyOn(console, "error").mockImplementation(() => {});
  kit.toss.mockReset();
  kit.state = createKitState();
  kit.state.rows.orders = () => ({
    id: "order_1",
    user_id: "student-1",
    status: "waiting_deposit",
    approval_status: "approved",
    paid_at: null,
    raw: {},
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("토스 조회는 프록시 없이 60초 타임아웃으로 나간다", async () => {
  kit.toss.mockResolvedValue(
    new Response(JSON.stringify({ code: "NOT_FOUND", message: "x" }), {
      status: 404,
    }),
  );

  const r = await post();

  expect(r.status).toBe(502);
  expect(kit.toss).toHaveBeenCalledTimes(1);
  expect(kit.toss.mock.calls[0]?.[1]).toMatchObject({
    direct: true,
    timeoutMs: 60_000,
  });
});

test("토스 조회가 타임아웃되면 500 이고 주문을 바꾸지 않는다", async () => {
  kit.toss.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));

  const r = await post();

  expect(r.status).toBe(500);
  expect(r.body).toMatchObject({ error: expect.any(String) });
  expect(kit.state.updates).toEqual([]);
});
