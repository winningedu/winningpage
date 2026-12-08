// /api/admin/manual-refunds 아래 수동처리 환불 라우트(REV-01#17, REV-01-2#9). 관리자 앱(api/_routes/admin/app.ts)이 .route("/manual-refunds", manualRefunds) 로 붙인다.
// 요청 검증과 응답 모양은 shared/refund/manual.ts 를 따른다. DB 함수는 auth.uid() 로 is_admin() 과 처리자를 보므로 관리자 본인 토큰 클라이언트로 부른다.
// 권한: 메뉴 refundRequests, GET 은 view, 쓰기는 edit(REV-01#19).

import {
  type ManualRefundContext,
  type ManualRefundQuote,
  type ManualRefundRow,
  manualRefundContextSchema,
  manualRefundCreateBody,
  manualRefundOrderQuery,
  manualRefundQuoteQuery,
} from "../../../shared/refund/manual.js";
import { admin, userClient } from "../../_lib/hono/admin.js";
import { adminFactory } from "../../_lib/hono/factory.js";
import { idempotency } from "../../_lib/hono/idempotency.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";
import { manualRefundQuote } from "../../_lib/refund/manualQuote.js";
import { reserveManualRefund } from "../../_lib/refund/manualRefund.js";
import { manualRpc, throwManualRpcError } from "../../_lib/refund/manualRpc.js";

const viewGuard = admin({
  permission: { key: "refundRequests" },
  unhandledMessage: "수동처리 환불 정보를 불러오지 못했어요.",
  logLabel: "[admin/manual-refunds]",
});

const editGuard = admin({
  permission: { key: "refundRequests", level: "edit" },
  unhandledMessage: "수동처리 환불을 처리하지 못했어요.",
  logLabel: "[admin/manual-refunds]",
});

export const manualRefunds = adminFactory
  .createApp()
  // GET /context?orderId=: 환불 창이 여는 순간에 읽는 값(최대 환불 금액, 시간대, 이용권이 남은 항목).
  .get(
    "/context",
    viewGuard,
    validate("query", manualRefundOrderQuery),
    async (c) => {
      const { orderId } = c.req.valid("query");
      const { data, error } = await manualRpc(
        userClient(c),
        "fn_manual_refund_context",
        { p_order_id: orderId },
      );
      if (error) throwManualRpcError(error);
      return c.json(
        manualRefundContextSchema.parse(data) satisfies ManualRefundContext,
      );
    },
  )
  .all("/context", methodNotAllowed("GET"))
  // GET /quote?orderId=&orderItemIds=&requestDate=: 고른 항목의 기본 환불 금액. 이용권을 이미 거둔 항목은 0 이라 사람이 조정한다(REV-01-2#10).
  .get(
    "/quote",
    viewGuard,
    validate("query", manualRefundQuoteQuery),
    async (c) => {
      const { orderId, orderItemIds, requestDate } = c.req.valid("query");
      return c.json(
        (await manualRefundQuote(userClient(c), {
          orderId,
          orderItemIds,
          requestDate,
        })) satisfies ManualRefundQuote,
      );
    },
  )
  .all("/quote", methodNotAllowed("GET"))
  // POST /: 수동처리 환불 한 건. 한도, 열린 신청, 요청일, 항목, 계좌는 예약 함수가 주문 잠금 아래에서 다시 본다.
  .post(
    "/",
    editGuard,
    idempotency(),
    validate("json", manualRefundCreateBody),
    async (c) => {
      const body = c.req.valid("json");
      const row = await reserveManualRefund(
        { admin: c.var.supabaseAdmin, user: userClient(c) },
        body,
      );
      return c.json({ ...row, source: "manual" } satisfies ManualRefundRow);
    },
  )
  .all("/", methodNotAllowed("POST"));
