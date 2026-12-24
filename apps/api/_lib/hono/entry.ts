// 컨설턴트의 학생 계정 진입. 진입 헤더가 온 요청을 공통 층에서 판정하고 사용자를 학생으로 바꾼다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  PREMIUM_ENTRY_HEADER,
  PREMIUM_ENTRY_ROUTES,
} from "@winning/shared/premium/entry.js";
import { z } from "zod";
import { baseFactory } from "#api/_lib/hono/factory.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { resolveUser, runAsEnteredStudent } from "#api/_lib/httpAuth.js";
import { AUTH_REQUIRED_MESSAGE } from "#api/_lib/httpResponse.js";
import { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";

const ENDED_MESSAGE = "학생 계정 진입이 끝났어요.";

const sessionIdSchema = z.uuid();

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

  // 요청마다 다시 확인한다. 반 이동, 정지, 기간 끝이 바로 막혀야 해서 저장해 두지 않는다.
  const supabaseAdmin = createSupabaseAdmin();
  const { data } = await supabaseAdmin.rpc("fn_premium_entry_student", {
    p_session: sessionId,
    p_consultant: consultant.userId,
  });
  const entry = data?.[0];
  if (!entry) throw ended();

  const { data: student, error } = await supabaseAdmin.auth.admin.getUserById(
    entry.student_id,
  );
  if (error || !student.user) {
    throw new Error("진입할 학생 계정을 읽지 못했습니다.", { cause: error });
  }
  // token 은 컨설턴트의 것 그대로다. 허용 라우트는 이 토큰으로 DB 를 부르지 않는다.
  await runAsEnteredStudent(
    { userId: student.user.id, user: student.user, token: consultant.token },
    next,
  );
});
