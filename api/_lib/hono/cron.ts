// defineHandler(auth:"cron") 를 Hono 미들웨어로 옮긴 것. Vercel Cron 대상 파일(api/cron/*.ts)이 쓴다.
//
// 순서는 defineHandler 와 같다: 오류 문구, 응답 헤더, X-Time-Zone(잘못된 값은 인증보다 먼저 400), CRON_SECRET Bearer 확인(401).
//   CRON_SECRET 이 없으면 무조건 401 이다(isAuthorizedCron, fail-closed). 통과하면 서비스 역할 DB 클라이언트를 둔다.

import { isAuthorizedCron } from "../cronAuth.js";
import { createSupabaseAdmin } from "../supabaseAdmin.js";
import { readTimeZone } from "../timeZone.js";
import { registered } from "./admin.js";
import { cronFactory } from "./factory.js";
import { ProblemError } from "./problem.js";
import { nodeHeaders } from "./request.js";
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
