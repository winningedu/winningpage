// 결제한 사람에게 보내는 결제 자동 취소 안내와 환불 계좌 입력 요청(REV-02#1.14, 1.15, 1.16, REV-02-1#2.8).
// 받는 사람은 요청자가 아니라 결제한 사람(orders.user_id)이다. 어떤 경우에도 던지지 않는다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("#api/_lib/messaging/alimtalkSend.js", () => ({ sendAndLog: send }));

import {
  notifyPayerAutoCanceled,
  requestRefundAccount,
} from "#api/_lib/payment/payerNotice.js";

const CANCEL_REASON =
  "결제 전에 주문이 종료되었습니다(학부모 반려 또는 다른 주문으로 변경).";

function fakeDb(opts: {
  order?: Record<string, unknown> | null;
  profile?: Record<string, unknown> | null;
  updateError?: boolean;
}) {
  const updates: { table: string; values: unknown; id: unknown }[] = [];
  const order =
    opts.order === undefined
      ? {
          id: "o1",
          order_name: "콜멘토 상담 1회",
          amount: 30000,
          user_id: "payer",
        }
      : opts.order;
  const profile =
    opts.profile === undefined
      ? { name: "김결제", phone: "010-1111-2222" }
      : opts.profile;
  const db = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === "orders" ? order : profile,
            error: null,
          }),
        }),
      }),
      update: (values: unknown) => ({
        eq: async (_col: string, id: unknown) => {
          updates.push({ table, values, id });
          return { error: opts.updateError ? { message: "x" } : null };
        },
      }),
    }),
  };
  return { db: db as never, updates };
}

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ status: "sent", logId: 1 });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("notifyPayerAutoCanceled", () => {
  test.each([
    ["canceled", "결제하신 수단으로 전액 취소했습니다."],
    [
      "refund_requested",
      "환불 신청을 접수했습니다. 결제하신 수단으로 전액 돌려드립니다.",
    ],
    [
      "refund_requested_account",
      "환불 신청을 접수했습니다. 마이페이지에서 환불 받을 계좌를 입력해 주세요.",
    ],
    [
      "virtual_account_canceled",
      "입금 전이라 결제된 금액은 없습니다. 발급된 가상계좌로 입금하지 마세요.",
    ],
  ] as const)(
    "%s 는 결제한 사람에게 주문 id 키로 보내고 환불안내를 원부 문구로 채운다",
    async (kind, refundText) => {
      const { db, updates } = fakeDb({});
      await notifyPayerAutoCanceled(db, "o1", kind);

      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith({
        supabaseAdmin: db,
        templateKey: "paymentAutoCanceled",
        phone: "010-1111-2222",
        profileId: "payer",
        variables: {
          고객명: "김결제",
          주문명: "콜멘토 상담 1회",
          금액: "30,000원",
          취소사유: CANCEL_REASON,
          환불안내: refundText,
        },
        dedupeKey: "paymentAutoCanceled:o1",
        meta: { orderId: "o1", kind },
      });
      expect(updates).toEqual([
        { table: "orders", values: { payer_notice_state: "sent" }, id: "o1" },
      ]);
    },
  );

  test("결제한 사람에게 휴대폰이 없으면 보내지 않고 no_phone 을 남긴다", async () => {
    const { db, updates } = fakeDb({
      profile: { name: "김결제", phone: null },
    });
    send.mockResolvedValue({ status: "skipped", reason: "no_phone" });
    await notifyPayerAutoCanceled(db, "o1", "canceled");
    expect(updates[0]?.values).toEqual({ payer_notice_state: "no_phone" });
  });

  test("발송이 실패하면 failed 를 남긴다", async () => {
    const { db, updates } = fakeDb({});
    send.mockResolvedValue({ status: "failed", reason: "x" });
    await notifyPayerAutoCanceled(db, "o1", "canceled");
    expect(updates[0]?.values).toEqual({ payer_notice_state: "failed" });
  });

  test("이미 보낸 주문(중복)은 상태를 덮어쓰지 않는다", async () => {
    const { db, updates } = fakeDb({});
    send.mockResolvedValue({ status: "skipped", reason: "duplicate" });
    await notifyPayerAutoCanceled(db, "o1", "canceled");
    expect(updates).toEqual([]);
  });

  test("주문이 없거나 발송이 던져도 던지지 않는다", async () => {
    await expect(
      notifyPayerAutoCanceled(fakeDb({ order: null }).db, "o1", "canceled"),
    ).resolves.toBeUndefined();
    send.mockRejectedValue(new Error("boom"));
    await expect(
      notifyPayerAutoCanceled(fakeDb({}).db, "o1", "canceled"),
    ).resolves.toBeUndefined();
  });
});

describe("requestRefundAccount", () => {
  test("가상계좌 자동 취소 실패 신청을 만들 때 요청사유를 원부 문구로 채워 신청 id 키로 보낸다", async () => {
    const { db } = fakeDb({});
    await requestRefundAccount(db, {
      orderId: "o1",
      amount: 30000,
      reason: "virtual_account_deposit",
      dedupeKey: "refundAccountRequest:o1:created",
    });
    expect(send).toHaveBeenCalledWith({
      supabaseAdmin: db,
      templateKey: "refundAccountRequest",
      phone: "010-1111-2222",
      profileId: "payer",
      variables: {
        고객명: "김결제",
        주문명: "콜멘토 상담 1회",
        환불금액: "30,000원",
        요청사유: "가상계좌로 입금하신 금액을 돌려드리기 위해서입니다.",
      },
      dedupeKey: "refundAccountRequest:o1:created",
      meta: { orderId: "o1", reason: "virtual_account_deposit" },
    });
  });

  test("토스가 계좌를 거절했을 때 요청사유가 다르다", async () => {
    const { db } = fakeDb({});
    await requestRefundAccount(db, {
      orderId: "o1",
      amount: 12000,
      reason: "toss_rejected",
      dedupeKey: "refundAccountRequest:o1:rejected:2026-12-15T00:00:00.000Z",
    });
    expect(send.mock.calls[0]?.[0].variables).toMatchObject({
      환불금액: "12,000원",
      요청사유: "입력하신 계좌의 계좌번호와 예금주가 일치하지 않습니다.",
    });
  });

  test("휴대폰이 없거나 발송이 던져도 던지지 않는다", async () => {
    send.mockRejectedValue(new Error("boom"));
    await expect(
      requestRefundAccount(fakeDb({}).db, {
        orderId: "o1",
        amount: 1,
        reason: "toss_rejected",
        dedupeKey: "k",
      }),
    ).resolves.toBeUndefined();
  });
});
