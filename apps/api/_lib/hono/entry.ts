// 컨설턴트의 학생 계정 진입. 진입 헤더가 온 요청을 공통 층에서 판정하고 사용자를 학생으로 바꾼다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  PREMIUM_ENTRY_HEADER,
  PREMIUM_ENTRY_ROUTES,
} from "@winning/shared/premium/entry.js";
import type { Context } from "hono";
import { z } from "zod";
import { baseFactory } from "#api/_lib/hono/factory.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { resolveUser, runAsEnteredStudent } from "#api/_lib/httpAuth.js";
import { AUTH_REQUIRED_MESSAGE } from "#api/_lib/httpResponse.js";
import { clean } from "#api/_lib/serviceAccess.js";
import { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";

const ENDED_MESSAGE = "학생 계정 진입이 끝났어요.";

const sessionIdSchema = z.uuid();

// check-service-access 가 묻는 service_key 와 진입 세션의 서비스 이름.
const SERVICE_BY_KEY = new Map([
  ["suhaeng", "수행평가"],
  ["inquiry", "심화탐구"],
  ["selfeval", "자기평가"],
]);

/** 본문의 service_key 가 가리키는 서비스. Hono 가 본문을 저장해 두므로 라우트가 다시 읽을 수 있다. */
async function askedService(c: Context): Promise<string | undefined> {
  const body: unknown = await c.req.json().catch(() => null);
  return SERVICE_BY_KEY.get(
    clean((body as { service_key?: unknown } | null)?.service_key),
  );
}

const ended = () =>
  new ProblemError(403, ENDED_MESSAGE, PROBLEM_CODE.PREMIUM_ENTRY_ENDED);

/** 헤더가 없으면 아무것도 하지 않는다. 헤더가 있으면 컨설턴트 자신으로 처리하는 길은 없다. */
export const premiumEntry = baseFactory.createMiddleware(async (c, next) => {
  const sessionId = c.req.header(PREMIUM_ENTRY_HEADER);
  if (sessionId === undefined) return next();
  c.set("unhandledMessage", "학생 계정 진입을 확인하지 못했어요.");
  c.set("logLabel", "premium-entry");

  const route = PREMIUM_ENTRY_ROUTES.find(
    ({ method, path }) => method === c.req.method && path === c.req.path,
  );
  if (!route || !sessionIdSchema.safeParse(sessionId).success) throw ended();

  const consultant = await resolveUser({ headers: nodeHeaders(c) });
  if (!consultant) {
    throw new ProblemError(
      401,
      AUTH_REQUIRED_MESSAGE,
      PROBLEM_CODE.UNAUTHENTICATED,
    );
  }

  c.set("entryConsultantId", consultant.userId);

  // 요청마다 다시 확인한다. 반 이동, 정지, 기간 끝이 바로 막혀야 해서 저장해 두지 않는다.
  const supabaseAdmin = createSupabaseAdmin();
  const { data, error: checkError } = await supabaseAdmin.rpc(
    "fn_premium_entry_student",
    { p_session: sessionId, p_consultant: consultant.userId },
  );
  // 일시 오류를 진입 종료로 답하면 화면이 진입을 끝낸다.
  if (checkError) {
    throw new Error("진입 확인 함수를 부르지 못했습니다.", {
      cause: checkError,
    });
  }
  const entry = data?.[0];
  if (!entry) throw ended();
  // 감사 기록의 서비스 이름이 실제와 같아야 해서 다른 서비스의 라우트는 거절한다.
  if ((route.service ?? (await askedService(c))) !== entry.service) {
    throw ended();
  }

  const { data: student, error } = await supabaseAdmin.auth.admin.getUserById(
    entry.student_id,
  );
  if (error || !student.user) {
    throw new Error("진입할 학생 계정을 읽지 못했습니다.", { cause: error });
  }
  c.set("entryStudentId", student.user.id);
  // token 은 컨설턴트의 것 그대로다. 허용 라우트는 이 토큰으로 DB 를 부르지 않는다.
  await runAsEnteredStudent(
    { userId: student.user.id, user: student.user, token: consultant.token },
    next,
  );
});
