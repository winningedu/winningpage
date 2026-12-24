// auth:"cron" 라우트의 Hono 미들웨어. Vercel Cron 대상 파일(apps/api/cron/*.ts)이 쓴다.
//
// 순서: 오류 문구, 응답 헤더, X-Time-Zone(잘못된 값은 인증보다 먼저 400), CRON_SECRET Bearer 확인(401).
//   CRON_SECRET 이 없으면 무조건 401 이다(isAuthorizedCron, fail-closed). 통과하면 서비스 역할 DB 클라이언트를 둔다.

import type { Handler } from "hono";
import { isAuthorizedCron } from "#api/_lib/cronAuth.js";
import { registered } from "#api/_lib/hono/admin.js";
import { type CronEnv, cronFactory } from "#api/_lib/hono/factory.js";
import {
  methodNotAllowed,
  notFoundHandler,
  ProblemError,
} from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import type { RouteOptions } from "#api/_lib/hono/types.js";
import { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";
import { readTimeZone } from "#api/_lib/timeZone.js";

interface CronRouteOptions extends RouteOptions {
  /** 401 문구. 생략하면 기본 문구를 쓴다. */
  authFailureMessage?: string;
}

interface CronAppOptions {
  /** 운영자가 손으로 두드리는 POST 도 같은 인증과 핸들러로 받는다(기본은 GET 만). */
  post?: boolean;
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

// Hono 는 HEAD 를 GET 핸들러로 답한다. cron GET 은 상태를 바꾸므로 어떤 일보다 먼저 405 로 막는다.
const rejectHead = (...allowed: string[]) =>
  cronFactory.createMiddleware(async (c, next) => {
    if (c.req.method === "HEAD") return methodNotAllowed(...allowed)(c, next);
    await next();
  });

/**
 * cron 대상 파일 하나의 Hono 앱. vercel.json crons 경로(path)로 오는 GET 만 받는다(options.post 면 POST 도).
 * export default { fetch: app.fetch } 로 내보내고, cronDispatcher 가 경로별로 넘긴다.
 */
export function cronApp(
  path: string,
  guard: ReturnType<typeof cronRoute>,
  handler: Handler<CronEnv>,
  options: CronAppOptions = {},
) {
  const allowed = options.post ? ["GET", "POST"] : ["GET"];
  const sub = cronFactory
    .createApp()
    .get("/", rejectHead(...allowed), guard, handler);
  if (options.post) sub.post("/", guard, handler);
  sub.all("/", methodNotAllowed(...allowed));
  return createRootApp().route(path, sub);
}

/**
 * 여러 cron 대상을 함수 하나로 받는 분배기. 원문 Request 를 그대로 넘기므로 인증, 405, 로그는 각 cronApp 이 처리한다.
 * vercel.json 이 crons 경로를 이 함수로 rewrite 한다(apps/api/_routes/app.test.ts).
 */
export function cronDispatcher(
  handlers: Record<
    string,
    { fetch: (request: Request) => Response | Promise<Response> }
  >,
) {
  const dispatcher = cronFactory.createApp().notFound(notFoundHandler);
  for (const [path, handler] of Object.entries(handlers)) {
    dispatcher.all(path, (c) => handler.fetch(c.req.raw));
  }
  return dispatcher;
}
