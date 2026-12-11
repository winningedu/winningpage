// /api/admin/sales-adjustments 아래 매출조정과 매출취소 라우트(REV-05). 관리자 앱(api/_routes/admin/app.ts)이 붙인다.
// 요청 검증과 응답 모양은 shared/sales-adjustment/contract.ts 를 따른다. DB 함수는 auth.uid() 로 권한과 처리자를 보므로 관리자 본인 토큰 클라이언트로 부른다.
// 권한: 매출내역의 부속 화면이라 메뉴 revenue 를 쓰고, 쓰기는 DB 함수와 같이 edit 를 본다.

import {
  saleAdjustmentBody,
  saleAdjustmentSchema,
  saleCancellationBody,
  saleCancellationSchema,
} from "#shared/sales-adjustment/contract.js";
import { admin, userClient } from "../../_lib/hono/admin.js";
import { adminFactory } from "../../_lib/hono/factory.js";
import { idempotency } from "../../_lib/hono/idempotency.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";

const editGuard = admin({
  permission: { key: "revenue", level: "edit" },
  unhandledMessage: "매출 조정을 처리하지 못했어요.",
  logLabel: "[admin/sales-adjustments]",
});

// 함수가 던지는 SQLSTATE 와 화면에 보일 문구. 여기 없는 오류는 500 으로 둔다(내부 정보가 섞일 수 있다).
const RPC_ERRORS: Record<
  string,
  { status: number; code: string; message: string }
> = {
  "42501": {
    status: 403,
    code: "FORBIDDEN",
    message: "관리자만 처리할 수 있어요.",
  },
  WC010: {
    status: 404,
    code: "ORDER_NOT_FOUND",
    message: "주문을 찾을 수 없습니다.",
  },
  WC180: {
    status: 409,
    code: "SALE_ALREADY_CANCELLED",
    message: "이미 취소된 매출 건입니다.",
  },
  WC181: {
    status: 409,
    code: "SALE_AMOUNT_CHANGED",
    message: "그 사이 결제 금액이 바뀌었습니다. 창을 다시 열어 주세요.",
  },
  WC183: {
    status: 409,
    code: "REFUND_REQUEST_OPEN",
    message:
      "이 주문에 진행 중인 환불 신청이 있어 연계 환불 신청을 만들 수 없습니다.",
  },
  WC184: {
    status: 409,
    code: "NOTHING_TO_REFUND",
    message: "이미 환불해 돌려줄 금액이 없습니다.",
  },
};

function throwRpcError(error: { code?: string }): never {
  const mapped = error.code ? RPC_ERRORS[error.code] : undefined;
  if (!mapped) throw new Error("sales adjustment rpc failed");
  throw new ProblemError(mapped.status, mapped.message, mapped.code);
}

export const salesAdjustments = adminFactory
  .createApp()
  // POST /: 매출조정을 등록한다(REV-05#2.4).
  .post(
    "/",
    editGuard,
    idempotency(),
    validate("json", saleAdjustmentBody),
    async (c) => {
      const body = c.req.valid("json");
      const { data, error } = await userClient(c).rpc("fn_adjust_sale", {
        p_order_item_id: body.orderItemId,
        p_type: body.type,
        p_before_amount: body.beforeAmount,
        p_after_amount: body.afterAmount,
        p_detail: body.detail,
        ...(body.processorName ? { p_processor: body.processorName } : {}),
      });
      if (error) throwRpcError(error);
      return c.json(saleAdjustmentSchema.parse(data), 201);
    },
  )
  .all("/", methodNotAllowed("POST"))
  // POST /cancellations: 매출취소를 등록한다(REV-05#5). PG 결제취소는 부르지 않는다.
  .post(
    "/cancellations",
    editGuard,
    idempotency(),
    validate("json", saleCancellationBody),
    async (c) => {
      const body = c.req.valid("json");
      const { data, error } = await userClient(c).rpc("fn_cancel_sale", {
        p_order_id: body.orderId,
        p_type: body.type,
        p_detail: body.detail,
        p_refund_needed: body.refundNeeded,
        ...(body.processorName ? { p_processor: body.processorName } : {}),
      });
      if (error) throwRpcError(error);
      return c.json(saleCancellationSchema.parse(data), 201);
    },
  )
  .all("/cancellations", methodNotAllowed("POST"));
