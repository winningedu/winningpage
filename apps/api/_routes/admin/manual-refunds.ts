// /api/admin/manual-refunds 아래 수동처리 환불 라우트(REV-01#17, REV-01-2#9). 관리자 앱(apps/api/_routes/admin/app.ts)이 .route("/manual-refunds", manualRefunds) 로 붙인다.
// 요청 검증과 응답 모양은 packages/shared/refund/manual.ts 를 따른다. DB 함수는 auth.uid() 로 is_admin() 과 처리자를 보므로 관리자 본인 토큰 클라이언트로 부른다.
// 권한: 메뉴 refundRequests, 환불 창이 쓰는 DB 함수가 edit 를 보므로 모든 라우트가 edit 다(REV-01#19).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@winning/core/db/database.types.js";
import {
  refundCashCompleteBody,
  refundIdParams,
} from "@winning/shared/refund/contract.js";
import {
  type ManualRefundContext,
  type ManualRefundQuote,
  type ManualRefundRow,
  type ManualRefundStoredRow,
  manualRefundContextSchema,
  manualRefundCreateBody,
  manualRefundOrderQuery,
  manualRefundQuoteQuery,
  manualRefundRowSchema,
  manualRefundStoredRowSchema,
  manualRefundWindowParams,
} from "@winning/shared/refund/manual.js";
import { z } from "zod";
import { admin, userClient } from "#api/_lib/hono/admin.js";
import { adminFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  failManualCardRefundAfterLookup,
  resumeManualCardRefund,
} from "#api/_lib/refund/manualCard.js";
import { manualRefundQuote } from "#api/_lib/refund/manualQuote.js";
import { reserveManualRefund } from "#api/_lib/refund/manualRefund.js";
import { throwManualRpcError } from "#api/_lib/refund/manualRpc.js";
import { readPassUsage } from "#api/_lib/refund/passUsage.js";

const editGuard = admin({
  permission: { key: "refundRequests", level: "edit" },
  unhandledMessage: "수동처리 환불을 처리하지 못했어요.",
  logLabel: "[admin/manual-refunds]",
});

// 함수가 돌려준 행에 출처를 붙인다. 환불 처리 대장의 온라인 신청 줄과 id 가 겹칠 수 있어 화면이 (source, id) 로 가른다.
const manualRefundRowOf = (data: unknown): ManualRefundRow =>
  manualRefundRowSchema.parse({ ...(data as object), source: "manual" });

// 화면에는 환불 계좌번호의 끝 4자리만 보인다. 다시 시도와 실패로 닫기는 서버가 저장된 값을 그대로 쓴다.
const maskAccount = (account: string | null) =>
  account === null
    ? null
    : `****${account.length > 4 ? account.slice(-4) : ""}`;

// 주문을 결제한 회원(orders.user_id)의 회원 정보 휴대폰. 개인정보라 로그에 남기지 않는다.
const payerPhoneOf = async (db: SupabaseClient<Database>, orderId: string) => {
  const order = await db
    .from("orders")
    .select("user_id")
    .eq("id", orderId)
    .maybeSingle();
  if (order.error) throw new Error("orders read failed");
  if (!order.data) return null;
  const profile = await db
    .from("profiles")
    .select("phone")
    .eq("id", order.data.user_id)
    .maybeSingle();
  if (profile.error) throw new Error("profiles read failed");
  return profile.data?.phone ?? null;
};

export const manualRefunds = adminFactory
  .createApp()
  // GET /context?orderId=: 환불 창이 여는 순간에 읽는 값(최대 환불 금액, 시간대, 이용권이 남은 항목).
  .get(
    "/context",
    editGuard,
    validate("query", manualRefundOrderQuery),
    async (c) => {
      const { orderId } = c.req.valid("query");
      const { data, error } = await userClient(c).rpc(
        "fn_manual_refund_context",
        { p_order_id: orderId },
      );
      if (error) throwManualRpcError(error);
      const context = manualRefundContextSchema
        .omit({ payer_phone: true, cash_allowed: true, items: true })
        .extend({
          items: z.array(
            manualRefundContextSchema.shape.items.element.omit({
              pass_usage: true,
            }),
          ),
        })
        .parse(data);
      const usage = await readPassUsage(c.var.supabaseAdmin, orderId);
      const cash = await userClient(c).rpc("fn_manual_refund_cash_allowed", {
        p_order_id: orderId,
      });
      if (cash.error) throwManualRpcError(cash.error);
      // 학생이 결제하고 학부모 명의 계좌로 받는 현금 전용 건만 송금 전에 결제한 학생에게 전화로 확인하므로 그때만 휴대폰을 읽는다.
      const cashOnly =
        context.student_paid && context.refund_account_hint?.parent_named;
      return c.json({
        ...context,
        items: context.items.map((item) => ({
          ...item,
          pass_usage: usage.get(item.order_item_id) ?? null,
        })),
        cash_allowed: cash.data === true,
        payer_phone: cashOnly
          ? await payerPhoneOf(c.var.supabaseAdmin, orderId)
          : null,
      } satisfies ManualRefundContext);
    },
  )
  .all("/context", methodNotAllowed("GET"))
  // GET /quote?orderId=&orderItemIds=&requestDate=: 고른 항목의 기본 환불 금액. 이용권을 이미 거둔 항목은 0 이라 사람이 조정한다(REV-01-2#10).
  .get(
    "/quote",
    editGuard,
    validate("query", manualRefundQuoteQuery),
    async (c) => {
      const { orderId, orderItemIds, grantIds, requestDate } =
        c.req.valid("query");
      return c.json(
        (await manualRefundQuote(userClient(c), {
          orderId,
          orderItemIds,
          grantIds,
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
  .all("/", methodNotAllowed("POST"))
  // POST /:id/cash-complete { transferProof }: 송금 증빙을 받고 현금 환급을 완료한다(REV-01-2#8). 환불 처리 대장의 처리일은 바뀌지 않는다.
  .post(
    "/:id/cash-complete",
    editGuard,
    idempotency(),
    validate("param", refundIdParams),
    validate("json", refundCashCompleteBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { data, error } = await userClient(c).rpc(
        "fn_manual_refund_complete_cash",
        {
          p_manual_refund_id: id,
          p_transfer_proof: c.req.valid("json").transferProof,
        },
      );
      if (error) throwManualRpcError(error);
      return c.json(manualRefundRowOf(data) satisfies ManualRefundRow);
    },
  )
  .all("/:id/cash-complete", methodNotAllowed("POST"))
  // GET /:windowKey: 처리 중 줄의 저장된 내용(금액, 종류, 방법, 사유, 요청일). 읽기 전용 함수 fn_manual_refund_resume 이 돌려주며 다시 시도 창이 보이는 값이다. 환불 계좌번호는 가려서 보낸다.
  .get(
    "/:windowKey",
    editGuard,
    validate("param", manualRefundWindowParams),
    async (c) => {
      const { windowKey } = c.req.valid("param");
      const { data, error } = await userClient(c).rpc(
        "fn_manual_refund_resume",
        { p_window_key: windowKey },
      );
      if (error) throwManualRpcError(error);
      const row = manualRefundStoredRowSchema.parse(data);
      return c.json({
        ...row,
        refund_account: maskAccount(row.refund_account),
      } satisfies ManualRefundStoredRow);
    },
  )
  .all("/:windowKey", methodNotAllowed("GET"))
  // POST /:windowKey/resume: 처리 중으로 남은 카드 줄을 저장된 내용과 같은 창 키로 결제사에 다시 요청한다(REV-01#17). 결제사 Idempotency-Key 와 확정 함수가 같은 창 키로 되풀이를 막아 따로 멱등 키를 받지 않는다.
  .post(
    "/:windowKey/resume",
    editGuard,
    validate("param", manualRefundWindowParams),
    async (c) => {
      const { windowKey } = c.req.valid("param");
      const row = await resumeManualCardRefund(
        { admin: c.var.supabaseAdmin, user: userClient(c) },
        windowKey,
      );
      return c.json({ ...row, source: "manual" } satisfies ManualRefundRow);
    },
  )
  .all("/:windowKey/resume", methodNotAllowed("POST"))
  // POST /:windowKey/fail-after-lookup: 처리 중 줄을 실패로 닫는다(REV-01#17). 먼저 결제사에서 이 창의 취소를 찾아 있으면 처리완료로 확정하고, 결제사 확인이 안 되면 닫지 않는다.
  .post(
    "/:windowKey/fail-after-lookup",
    editGuard,
    validate("param", manualRefundWindowParams),
    async (c) => {
      const { windowKey } = c.req.valid("param");
      const row = await failManualCardRefundAfterLookup(
        { admin: c.var.supabaseAdmin, user: userClient(c) },
        windowKey,
      );
      return c.json({ ...row, source: "manual" } satisfies ManualRefundRow);
    },
  )
  .all("/:windowKey/fail-after-lookup", methodNotAllowed("POST"));
