// auth:"console" 라우트의 Hono 미들웨어. 교사, 학교 관리자, 본사 대행이 쓰는 콘솔 라우트가 쓴다.
//
// 순서: 오류 문구, 응답 헤더, X-Time-Zone(잘못된 값은 인증보다 먼저 400), Bearer 토큰 인증(401 UNAUTHENTICATED),
//   콘솔 행위자(403 NOT_CONSOLE), 임시 비밀번호(403 MUST_CHANGE_PASSWORD), 전체 관리자 전용(403 NOT_SCHOOL_ADMIN), 읽기 전용 대행의 쓰기(403 READ_ONLY_PROXY).
//   라우트 파일마다 const guard = consoleAuth({...}) 를 하나 만들어 메서드 라우트의 첫 미들웨어로 쓴다.
//   감사 행은 라우트가 writeConsoleAuditLog 로 직접 남긴다(콘솔 라우트에는 자동 감사 행이 없다).

import { CONSOLE_ERROR } from "@winning/shared/console/contract.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { resolveConsoleActor } from "#api/_lib/console/actor.js";
import { registered } from "#api/_lib/hono/admin.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import type { RouteOptions } from "#api/_lib/hono/types.js";
import { resolveUser } from "#api/_lib/httpAuth.js";
import { AUTH_REQUIRED_MESSAGE } from "#api/_lib/httpResponse.js";
import { isReadMethod } from "#api/_lib/qaAccount.js";
import { createSupabaseAdmin } from "#api/_lib/supabaseAdmin.js";
import { readTimeZone } from "#api/_lib/timeZone.js";

export interface ConsoleRouteOptions extends RouteOptions {
  /** "schoolAdmin" 이면 담임을 403 으로 막는다(대행은 통과). */
  consoleRole?: "schoolAdmin";
  /** 임시 비밀번호 상태의 계정도 허용한다(비밀번호 설정 라우트용). */
  allowMustChange?: boolean;
  /** 읽기 전용 대행에서도 GET 이 아닌 요청을 허용한다. 데이터를 바꾸지 않는 POST(미리보기, 내려받기와 출력 기록)만 켠다. */
  allowReadOnlyProxy?: boolean;
  /** Authorization 헤더가 없으면 폼 본문의 token 필드를 Bearer 토큰으로 쓴다. 숨김 form 제출은 헤더를 실을 수 없다. */
  formToken?: boolean;
}

export const consoleAuth = (options: ConsoleRouteOptions) =>
  registered(
    consoleFactory.createMiddleware(async (c, next) => {
      c.set("unhandledMessage", options.unhandledMessage);
      c.set("logLabel", options.logLabel);
      for (const [key, value] of Object.entries(options.headers ?? {})) {
        c.header(key, value);
      }
      const timeZone = readTimeZone({ headers: nodeHeaders(c) });
      if (timeZone) c.set("timeZone", timeZone);

      const headers = nodeHeaders(c);
      if (options.formToken && !headers.authorization) {
        const form = (c.req.header("content-type") ?? "").includes(
          "application/x-www-form-urlencoded",
        )
          ? await c.req.parseBody()
          : {};
        if (typeof form.token === "string" && form.token !== "") {
          headers.authorization = `Bearer ${form.token}`;
        }
      }
      const authed = await resolveUser({ headers });
      if (!authed) {
        throw new ProblemError(
          401,
          AUTH_REQUIRED_MESSAGE,
          PROBLEM_CODE.UNAUTHENTICATED,
        );
      }
      c.set("userId", authed.userId);
      c.set("user", authed.user);
      c.set("token", authed.token);
      const supabaseAdmin = createSupabaseAdmin();
      c.set("supabaseAdmin", supabaseAdmin);

      const actor = await resolveConsoleActor(supabaseAdmin, authed.userId);
      if (!actor) {
        throw new ProblemError(
          403,
          "선생님 화면 권한이 없습니다.",
          CONSOLE_ERROR.NOT_CONSOLE,
        );
      }
      if (actor.mustChangePassword && !options.allowMustChange) {
        throw new ProblemError(
          403,
          "임시 비밀번호를 먼저 변경해 주세요.",
          CONSOLE_ERROR.MUST_CHANGE_PASSWORD,
        );
      }
      if (options.consoleRole === "schoolAdmin" && actor.kind === "homeroom") {
        throw new ProblemError(
          403,
          "전체 관리자만 사용할 수 있습니다.",
          CONSOLE_ERROR.NOT_SCHOOL_ADMIN,
        );
      }
      if (
        actor.readOnly &&
        !options.allowReadOnlyProxy &&
        !isReadMethod(c.req.method)
      ) {
        throw new ProblemError(
          403,
          "읽기 전용 대행 중에는 바꿀 수 없습니다.",
          CONSOLE_ERROR.READ_ONLY_PROXY,
        );
      }
      c.set("consoleActor", actor);
      await next();
    }),
    { auth: "console" },
  );
