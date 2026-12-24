// POST /api/premium/consult-request: 로그인한 학생의 재등록 상담 요청(COM-009, N-07).
// 요청 행과 알림 행은 fn_premium_request_consult 가 한 트랜잭션으로 쓴다. 중복 요청은 idempotency() 가 막는다.

import {
  PREMIUM_ACCESS_CODE,
  type premiumConsultRequestSchema,
} from "@winning/shared/premium/access.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { premiumMember } from "#api/_lib/premium/access.js";

// 본사 상담 신청 목록의 "상담 서비스" 칸에 남는 값.
// 뒤에 N-07 알림톡의 상담항목에도 그대로 쓰인다(COM-009, MY-004).
const SERVICE = "재등록";

const guard = user({
  unhandledMessage: "상담 요청을 보내지 못했어요.",
  logLabel: "[premium/consult-request]",
});

export const consultRequest = userFactory
  .createApp()
  .post(
    "/",
    guard,
    premiumMember({ consultRequest: true }),
    idempotency(),
    async (c) => {
      const { data, error } = await c.var.supabaseAdmin.rpc(
        "fn_premium_request_consult",
        { p_student: c.var.user.id, p_service: SERVICE, p_message: "" },
      );
      if (error?.code === "WC190") {
        throw new ProblemError(
          409,
          "상담 요청을 받을 수 없어요. 담당 컨설턴트에게 문의해 주세요.",
          PREMIUM_ACCESS_CODE.CONSULT_REJECTED,
        );
      }
      if (error) {
        throw new Error(`fn_premium_request_consult: ${error.message}`);
      }
      const body: z.input<typeof premiumConsultRequestSchema> = {
        requestId: data[0].request_id,
      };
      return c.json(body, 201);
    },
  )
  .all("/", methodNotAllowed("POST"));
