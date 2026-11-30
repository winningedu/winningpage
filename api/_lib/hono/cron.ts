// defineHandler(auth:"cron") 를 Hono 미들웨어로 옮긴 것. Vercel Cron 대상 파일(api/cron/*.ts)이 쓴다.
//
// 순서는 defineHandler 와 같다: 오류 문구, 응답 헤더, X-Time-Zone(잘못된 값은 인증보다 먼저 400), CRON_SECRET Bearer 확인(401).
//   CRON_SECRET 이 없으면 무조건 401 이다(isAuthorizedCron, fail-closed). 통과하면 서비스 역할 DB 클라이언트를 둔다.

import type { Handler } from "hono";
import { isAuthorizedCron } from "../cronAuth.js";
import { createSupabaseAdmin } from "../supabaseAdmin.js";
import { readTimeZone } from "../timeZone.js";
import { registered } from "./admin.js";
import { type CronEnv, cronFactory } from "./factory.js";
import { methodNotAllowed, ProblemError } from "./problem.js";
import { nodeHeaders } from "./request.js";
import { createRootApp } from "./root.js";
import type { RouteOptions } from "./types.js";

interface CronRouteOptions extends RouteOptions {
  /** 401 문구. 생략하면 defineHandler 의 기본 문구다. */
  authFailureMessage?: string;
}

const CRON_REQUIRED_MESSAGE = "인증이 필요합니다.";
const CRON_REQUIRED_CODE = "UNAUTHORIZED";

export const cronRoute = (options: CronRouteOptions) =>
  registered(
    cronFactory.createMiddleware(async (c, next) => {
      c.set("unhandledMessage", options.unhandledMessage);
      c.set("logLabel", options.logLabel);
      for (const [key, value] of Object.entries(options.headers ?? {})) {
        c.header(key, value);
      }
      const timeZone = readTimeZone({ headers: nodeHeaders(c) });
      if (timeZone) c.set("timeZone", timeZone);

      if (!isAuthorizedCron({ headers: nodeHeaders(c) })) {
        throw new ProblemError(
          401,
          options.authFailureMessage ?? CRON_REQUIRED_MESSAGE,
          CRON_REQUIRED_CODE,
        );
      }
      c.set("supabaseAdmin", createSupabaseAdmin());
      await next();
    }),
    { auth: "cron" },
  );

// Hono 는 HEAD 를 GET 핸들러로 답한다. cron GET 은 상태를 바꾸므로 defineHandler 처럼 어떤 일보다 먼저 405 로 막는다.
const rejectHead = cronFactory.createMiddleware(async (c, next) => {
  if (c.req.method === "HEAD") return methodNotAllowed("GET")(c, next);
  await next();
});

/**
 * cron 대상 파일 하나의 진입 함수. vercel.json crons 경로(path)로 오는 GET 만 받는다.
 * 파일은 api/ 바로 밑 단독 진입으로 남고(CLAUDE.md), export default 로 이 값을 내보낸다.
 */
export function cronEntry(
  path: string,
  guard: ReturnType<typeof cronRoute>,
  handler: Handler<CronEnv>,
) {
  const app = createRootApp().route(
    path,
    cronFactory
      .createApp()
      .get("/", rejectHead, guard, handler)
      .all("/", methodNotAllowed("GET")),
  );
  return { fetch: app.fetch };
}
