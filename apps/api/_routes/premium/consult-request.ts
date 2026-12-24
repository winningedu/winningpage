// POST /api/premium/consult-request: 로그인한 학생의 재등록 상담 요청(COM-009, N-07).
// 요청 행과 알림 행은 fn_premium_request_consult 가 한 트랜잭션으로 쓴다. 같은 키의 재전송은 idempotency() 가,
// 처리 전인 요청이 있는 학생의 새 요청은 아래 조회가 막는다. 조회는 idempotency() 뒤라 같은 키는 저장한 201 을 받는다.
// POST /option 은 신청하지 않은 옵션의 상담 요청(RPT-004, P14)이다.

import {
  PREMIUM_ACCESS_CODE,
  type premiumConsultRequestSchema,
} from "@winning/shared/premium/access.js";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { premiumOptionConsultSchema } from "@winning/shared/premium/rounds.js";
import type { z } from "zod";
import { scheduleAfterResponse } from "#api/_lib/afterResponse.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { premiumMember } from "#api/_lib/premium/access.js";
import { sendPremiumNotifications } from "#api/_lib/premium/notify.js";
import { assertOptionRequestable } from "#api/_lib/premium/optionConsult.js";
import type { Db } from "#api/_lib/types.js";

// 본사 상담 신청 목록의 "상담 서비스" 칸에 남는 값.
// 뒤에 N-07 알림톡의 상담항목에도 그대로 쓰인다(COM-009, MY-004).
const SERVICE = "재등록";

const guard = user({
  unhandledMessage: "상담 요청을 보내지 못했어요.",
  logLabel: "[premium/consult-request]",
});

async function requestConsult(db: Db, studentId: string, service: string) {
  const open = await db
    .from("premium_consult_requests")
    .select("id")
    .eq("student_id", studentId)
    .eq("service", service)
    .eq("status", "new")
    .limit(1);
  if (open.error) {
    throw new Error(`premium_consult_requests: ${open.error.message}`);
  }
  if (open.data.length > 0) {
    throw new ProblemError(
      409,
      "이미 상담 요청을 보냈어요. 연락을 기다려 주세요.",
      PREMIUM_ACCESS_CODE.CONSULT_ALREADY_SENT,
    );
  }
  const { data, error } = await db.rpc("fn_premium_request_consult", {
    p_student: studentId,
    p_service: service,
    p_message: "",
  });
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
  scheduleAfterResponse(() =>
    sendPremiumNotifications(db, data[0].notification_ids),
  );
  const body: z.input<typeof premiumConsultRequestSchema> = {
    requestId: data[0].request_id,
  };
  return body;
}

export const consultRequest = userFactory
  .createApp()
  .post(
    "/",
    guard,
    premiumMember({ consultRequest: true }),
    idempotency(),
    async (c) =>
      c.json(
        await requestConsult(c.var.supabaseAdmin, c.var.user.id, SERVICE),
        201,
      ),
  )
  .all("/", methodNotAllowed("POST"))
  .post(
    "/option",
    guard,
    // 앞의 문은 이용 중인 회원만(종료한 학생은 막는다), 뒤의 문은 학생만(학부모를 막는다) 통과시킨다.
    premiumMember(),
    premiumMember({ consultRequest: true }),
    idempotency(),
    validate("json", premiumOptionConsultSchema),
    async (c) => {
      const { item } = c.req.valid("json");
      const option = PREMIUM_ITEMS.find((entry) => entry.item === item);
      if (!option) throw new Error(`premium option: ${item}`);
      await assertOptionRequestable(c.var.supabaseAdmin, c.var.user.id, option);
      const body = await requestConsult(
        c.var.supabaseAdmin,
        c.var.user.id,
        option.name,
      );
      return c.json(body, 201);
    },
  )
  .all("/option", methodNotAllowed("POST"));
