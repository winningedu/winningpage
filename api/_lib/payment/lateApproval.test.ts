// 늦게 온 결제를 시스템이 자동 취소하거나 자동 취소 실패 신청을 열면 결제한 사람에게 알린다(REV-02#1.14, 1.15).
// 알림은 돈과 기록이 남은 뒤에만 가고, 알림이 어떻게 되든 결과 종류는 그대로다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const toss = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const requestAccount = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/tossFetch.js", () => ({ tossFetch: toss }));
vi.mock("#api/_lib/payment/payerNotice.js", () => ({
  notifyPayerAutoCanceled: notify,
  requestRefundAccount: requestAccount,
}));

import { refundLateApproval } from "#api/_lib/payment/lateApproval.js";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

function fakeAdmin(rpcs: Record<string, { data?: unknown; error?: unknown }>) {
  return {
    rpc: vi.fn(async (name: string) => ({
      data: rpcs[name]?.data ?? null,
      error: rpcs[name]?.error ?? null,
    })),
  } as never;
}

const card = {
  paymentKey: "pk",
  method: "카드",
  approvedAt: "2026-12-15T00:00:00Z",
};
const base = { orderId: "o1", approvalStatus: "rejected", secretKey: "sk" };

beforeEach(() => {
  toss.mockReset();
  notify.mockReset();
  requestAccount.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("refundLateApproval 결제한 사람 알림", () => {
  test("저절로 취소하면 결제한 사람에게 결제 자동 취소 안내를 주문 id 키로 한 번만 보낸다", async () => {
    toss.mockResolvedValueOnce(
      json(200, { status: "CANCELED", cancels: [{}] }),
    );
    const db = fakeAdmin({ fn_late_cancel_blocked: { data: false } });

    const outcome = await refundLateApproval(db, { ...base, payment: card });

    expect(outcome).toEqual({ kind: "auto_canceled" });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(db, "o1", "canceled");
    expect(requestAccount).not.toHaveBeenCalled();
  });

  test("토스 취소가 실패해 자동 취소 실패 신청을 열면 환불 접수 안내를 보낸다", async () => {
    toss
      .mockResolvedValueOnce(json(400, { code: "NOT_CANCELABLE_PAYMENT" }))
      .mockResolvedValueOnce(json(200, { status: "DONE" }));
    const db = fakeAdmin({ fn_late_cancel_blocked: { data: false } });

    const outcome = await refundLateApproval(db, { ...base, payment: card });

    expect(outcome).toEqual({ kind: "auto_cancel_failed" });
    expect(notify).toHaveBeenCalledWith(db, "o1", "refund_requested");
    expect(requestAccount).not.toHaveBeenCalled();
  });

  test("가상계좌 입금이면 계좌 입력 안내와 환불 계좌 입력 요청을 함께 보낸다", async () => {
    const db = fakeAdmin({
      fn_open_auto_cancel_refund: { data: { id: 9, amount: 30000 } },
    });

    const outcome = await refundLateApproval(db, {
      ...base,
      payment: { ...card, method: "가상계좌", virtualAccount: {} },
    });

    expect(outcome).toEqual({ kind: "late_deposit_refund" });
    expect(notify).toHaveBeenCalledWith(db, "o1", "refund_requested_account");
    expect(requestAccount).toHaveBeenCalledWith(db, {
      orderId: "o1",
      amount: 30000,
      reason: "virtual_account_deposit",
      dedupeKey: "refundAccountRequest:o1:created",
    });
    expect(toss).not.toHaveBeenCalled();
  });

  test("신청 기록이 영구 오류로 실패하면 알리지 않는다", async () => {
    const db = fakeAdmin({
      fn_open_auto_cancel_refund: { error: { code: "23505", message: "dup" } },
    });
    const outcome = await refundLateApproval(db, {
      ...base,
      payment: { ...card, method: "가상계좌" },
    });
    expect(outcome.kind).toBe("permanent_db_error");
    expect(notify).not.toHaveBeenCalled();
    expect(requestAccount).not.toHaveBeenCalled();
  });

  test("이미 처리된 환불이 있으면 알리지 않는다", async () => {
    const db = fakeAdmin({ fn_late_cancel_blocked: { data: true } });
    const outcome = await refundLateApproval(db, { ...base, payment: card });
    expect(outcome).toEqual({ kind: "refund_already_handled" });
    expect(notify).not.toHaveBeenCalled();
  });
});
