// 컨설턴트의 학생 계정 진입. 진입 헤더가 온 요청을 공통 층에서 판정한다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import { baseFactory } from "#api/_lib/hono/factory.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

const ENDED_MESSAGE = "학생 계정 진입이 끝났어요.";

const ended = () =>
  new ProblemError(403, ENDED_MESSAGE, PROBLEM_CODE.PREMIUM_ENTRY_ENDED);

/** 헤더가 없으면 아무것도 하지 않는다. 헤더가 있으면 컨설턴트 자신으로 처리하는 길은 없다. */
export const premiumEntry = baseFactory.createMiddleware(async (c, next) => {
  if (c.req.header(PREMIUM_ENTRY_HEADER) === undefined) return next();
  throw ended();
});
