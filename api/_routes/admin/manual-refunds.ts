// /api/admin/manual-refunds 아래 수동처리 환불 라우트(REV-01#17, REV-01-2#9). 관리자 앱(api/_routes/admin/app.ts)이 .route("/manual-refunds", manualRefunds) 로 붙인다.
// 요청 검증과 응답 모양은 shared/refund/manual.ts 를 따른다. DB 함수는 auth.uid() 로 is_admin() 과 처리자를 보므로 관리자 본인 토큰 클라이언트로 부른다.
// 권한: 메뉴 refundRequests, GET 은 view, 쓰기는 edit(REV-01#19).

import {
  type ManualRefundContext,
  manualRefundContextSchema,
  manualRefundOrderQuery,
} from "../../../shared/refund/manual.js";
import { admin, userClient } from "../../_lib/hono/admin.js";
import { adminFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { validate } from "../../_lib/hono/validate.js";
import { manualRpc } from "../../_lib/refund/manualRpc.js";

interface RpcProblem {
  status: 400 | 403 | 404 | 409;
  code: string;
  message: string;
}

// 함수가 던지는 SQLSTATE 와 화면에 보일 문구. 여기 없는 오류는 500 으로 둔다(내부 정보가 섞일 수 있다).
const RPC_ERRORS: Record<string, RpcProblem> = {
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
};

function throwRpcError(error: { code?: string }): never {
  const mapped = error.code ? RPC_ERRORS[error.code] : undefined;
  if (!mapped) throw new Error("manual refund rpc failed");
  throw new ProblemError(mapped.status, mapped.message, mapped.code);
}

const viewGuard = admin({
  permission: { key: "refundRequests" },
  unhandledMessage: "수동처리 환불 정보를 불러오지 못했어요.",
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
      if (error) throwRpcError(error);
      return c.json(
        manualRefundContextSchema.parse(data) satisfies ManualRefundContext,
      );
    },
  )
  .all("/context", methodNotAllowed("GET"));
