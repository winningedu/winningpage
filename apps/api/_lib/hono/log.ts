// 요청당 한 줄 로그. 토큰, 본문, 쿼리, 개인정보는 싣지 않는다. 키와 순서는 정해져 있다.

import { baseFactory } from "#api/_lib/hono/factory.js";
import { rawPath } from "#api/_lib/hono/request.js";

export const requestLog = baseFactory.createMiddleware(async (c, next) => {
  const startedAt = performance.now();
  await next();
  const studentId = c.get("entryStudentId");
  console.log(
    JSON.stringify({
      requestId: c.req.header("x-vercel-id") ?? null,
      route: rawPath(c),
      method: c.req.method,
      status: c.res.status,
      durationMs: Math.round(performance.now() - startedAt),
      // 진입 중의 c.var.userId 는 학생이라 컨설턴트를 먼저 읽는다.
      userId: c.get("entryConsultantId") ?? c.get("userId") ?? null,
      ...(studentId && { studentId }),
    }),
  );
});
