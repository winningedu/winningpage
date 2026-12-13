import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

import type { ManualRefundCreateBody } from "#shared/refund/manual.js";
import { ApiError } from "@/lib/http/client";
import {
  completeManualCashRefund,
  createManualRefund,
  manualRefundContextQuery,
  manualRefundQuoteQuery,
} from "@/pages/admin/revenue/manualRefundApi";

const BODY: ManualRefundCreateBody = {
  windowKey: "6f1d2c3a-1b2c-4d5e-8f90-123456789abc",
  orderId: "ORD-1",
  orderItemIds: [11],
  kind: "general",
  method: "card",
  amount: 5000,
  adjusted: false,
  settlement_status: "정산대기",
  reason: "고객 요청",
  requestDate: "2026-12-08",
};

const keyOf = (call: number) => {
  const init = mocks.post.mock.calls[call]?.[1] as {
    headers: Record<string, string>;
  };
  return init.headers["Idempotency-Key"];
};

beforeEach(() => {
  mocks.post.mockReset();
  mocks.get.mockReset();
});

describe("수동처리 환불 호출", () => {
  it("창이 열릴 때 읽는 값은 주문 번호로 context 를 부른다", async () => {
    mocks.get.mockResolvedValue({ any: 1 });
    const options = manualRefundContextQuery("ORD-1");
    expect(options.queryKey).toContain("ORD-1");
    // 응답 검증은 계약 스키마가 맡으므로 모양이 틀리면 던진다.
    await expect(
      (options.queryFn as (c: { signal: AbortSignal }) => Promise<unknown>)({
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow();
    expect(mocks.get).toHaveBeenCalledWith(
      "admin/manual-refunds/context",
      expect.objectContaining({ searchParams: { orderId: "ORD-1" } }),
    );
  });

  it("견적은 고른 항목과 요청일을 쉼표로 이어 보낸다", async () => {
    mocks.get.mockResolvedValue({
      calculated: 1,
      final: 1,
      clamped_reason: null,
      max_refund: 1,
      refund_due_date: null,
    });
    const options = manualRefundQuoteQuery({
      orderId: "ORD-1",
      orderItemIds: [11, 12],
      requestDate: "2026-12-08",
    });
    await (options.queryFn as (c: { signal: AbortSignal }) => Promise<unknown>)(
      { signal: new AbortController().signal },
    );
    expect(mocks.get).toHaveBeenCalledWith(
      "admin/manual-refunds/quote",
      expect.objectContaining({
        searchParams: {
          orderId: "ORD-1",
          orderItemIds: "11,12",
          requestDate: "2026-12-08",
        },
      }),
    );
  });

  it("접수는 같은 창 키를 본문에 싣고 Idempotency-Key 를 보낸다", async () => {
    mocks.post.mockResolvedValue({
      id: 1,
      source: "manual",
      status: "completed",
      amount: 5000,
    });
    await createManualRefund(BODY);
    expect(mocks.post).toHaveBeenCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({
        json: BODY,
        headers: { "Idempotency-Key": expect.any(String) },
      }),
    );
  });

  it("결과를 알 수 없는 5xx 뒤 같은 내용으로 다시 보내면 새 Idempotency-Key 에 같은 창 키다", async () => {
    mocks.post.mockRejectedValueOnce(
      new ApiError({
        status: 502,
        code: "MANUAL_REFUND_TOSS_OUTCOME_UNKNOWN",
        detail: "x",
      }),
    );
    await expect(createManualRefund(BODY)).rejects.toThrow();
    mocks.post.mockResolvedValue({
      id: 1,
      source: "manual",
      status: "completed",
      amount: 5000,
    });
    await createManualRefund(BODY);

    expect(keyOf(1)).not.toBe(keyOf(0));
    expect(mocks.post).toHaveBeenLastCalledWith(
      "admin/manual-refunds",
      expect.objectContaining({ json: BODY }),
    );
  });

  it("응답을 받지 못한 재전송은 같은 키를 쓴다", async () => {
    mocks.post.mockRejectedValueOnce(
      new ApiError({ status: null, code: "NETWORK", detail: "x" }),
    );
    await expect(createManualRefund(BODY)).rejects.toThrow();
    mocks.post.mockResolvedValue({
      id: 1,
      source: "manual",
      status: "completed",
      amount: 5000,
    });
    await createManualRefund(BODY);
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it("현금 완료 처리는 수동처리 id 의 cash-complete 로 송금 증빙을 보낸다", async () => {
    mocks.post.mockResolvedValue({
      id: 3,
      source: "manual",
      status: "completed",
      amount: 5000,
    });
    await completeManualCashRefund(3, { transferProof: "송금증 1" });
    expect(mocks.post).toHaveBeenCalledWith(
      "admin/manual-refunds/3/cash-complete",
      expect.objectContaining({ json: { transferProof: "송금증 1" } }),
    );
  });
});
