// auth:"none" 라우트의 Hono 미들웨어. 인증 없는 계정 라우트(휴대폰 인증, 로그인, 비밀번호 찾기 등)가 쓴다.
//
// 순서: 오류 문구, 응답 헤더, X-Time-Zone(잘못된 값은 핸들러 전에 400). 인증은 하지 않는다.
//   토큰을 읽는 라우트는 핸들러가 직접 resolveUser 를 부른다(400 검증이 401 보다 먼저인 라우트가 있다).
//   DB 클라이언트는 lazy getter 로 핸들러가 처음 부를 때 만든다. 그 전에 끝나는 400 은 환경 변수 없이도 응답한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { registered } from "#api/_lib/hono/admin.js";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import type { RouteOptions } from "#api/_lib/hono/types.js";
import { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";
import { readTimeZone } from "#api/_lib/timeZone.js";

export const publicRoute = (options: RouteOptions) =>
  registered(
    publicFactory.createMiddleware(async (c, next) => {
      c.set("unhandledMessage", options.unhandledMessage);
      c.set("logLabel", options.logLabel);
      for (const [key, value] of Object.entries(options.headers ?? {})) {
        c.header(key, value);
      }
      const timeZone = readTimeZone({ headers: nodeHeaders(c) });
      if (timeZone) c.set("timeZone", timeZone);

      let client: SupabaseClient | undefined;
      c.set("supabaseAdmin", () => {
        client ??= createSupabaseAdmin();
        return client;
      });
      await next();
    }),
    { auth: "none" },
  );
