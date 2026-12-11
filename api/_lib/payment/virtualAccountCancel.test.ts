// 학부모가 반려하거나 대체한 주문에 미입금 가상계좌가 발급돼 있으면 토스에서 취소한다(사용자 결정 2026-12-07).
// 결제를 시작한 적 없는 주문(payment_started_at 없음)은 가상계좌가 있을 수 없어 토스를 부르지 않는다. 실패는 기록과 로그만 하고 던지지 않는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const toss = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/tossFetch.js", () => ({ tossFetch: toss }));

import { cancelVirtualAccountAfterClose } from "#api/_lib/payment/virtualAccountCancel.js";

const ORDER_ID = "order_va";
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

function fakeAdmin(row: Record<string, unknown> | null) {
  const updates: unknown[] = [];
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: row, error: null }),
        }),
      }),
      update: (values: unknown) => ({
        eq: async () => {
          updates.push(values);
          return { error: null };
        },
      }),
    }),
  };
  return { client: client as never, updates };
}

beforeEach(() => {
  toss.mockReset();
  vi.stubEnv("TOSS_SECRET_KEY", "test_sk");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T00:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("cancelVirtualAccountAfterClose", () => {
  test("결제를 시작한 적 없는 주문은 토스를 부르지 않는다", async () => {
    const { client, updates } = fakeAdmin({
      id: ORDER_ID,
      payment_started_at: null,
      raw: null,
    });

    await cancelVirtualAccountAfterClose(client, ORDER_ID);

    expect(toss).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  test("토스 조회가 입금 대기면 전액 취소하고 주문 raw 에 남긴다", async () => {
    const { client, updates } = fakeAdmin({
      id: ORDER_ID,
      payment_started_at: "2026-12-06T00:00:00Z",
      raw: { kept: true },
    });
    const canceled = { status: "CANCELED" };
    toss
      .mockResolvedValueOnce(
        json(200, { status: "WAITING_FOR_DEPOSIT", paymentKey: "pk_va" }),
      )
      .mockResolvedValueOnce(json(200, canceled));

    await cancelVirtualAccountAfterClose(client, ORDER_ID);

    expect(toss.mock.calls.map(([url]) => url)).toEqual([
      `https://api.tosspayments.com/v1/payments/orders/${ORDER_ID}`,
      "https://api.tosspayments.com/v1/payments/pk_va/cancel",
    ]);
    expect(updates).toEqual([
      {
        raw: {
          kept: true,
          virtual_account_cancel: {
            at: "2026-12-07T00:00:00.000Z",
            toss: canceled,
          },
        },
      },
    ]);
  });

  test("토스 조회가 입금 대기가 아니면(결제 없음 포함) 취소하지 않는다", async () => {
    const { client, updates } = fakeAdmin({
      id: ORDER_ID,
      payment_started_at: "2026-12-06T00:00:00Z",
      raw: {},
    });
    toss.mockResolvedValueOnce(json(404, { code: "NOT_FOUND_PAYMENT" }));

    await cancelVirtualAccountAfterClose(client, ORDER_ID);

    expect(toss).toHaveBeenCalledTimes(1);
    expect(updates).toEqual([]);
  });

  test("토스 호출이 던져도 밖으로 던지지 않는다", async () => {
    const { client } = fakeAdmin({
      id: ORDER_ID,
      payment_started_at: "2026-12-06T00:00:00Z",
      raw: {},
    });
    toss.mockRejectedValueOnce(new Error("timeout"));

    await expect(
      cancelVirtualAccountAfterClose(client, ORDER_ID),
    ).resolves.toBeUndefined();
  });
});
