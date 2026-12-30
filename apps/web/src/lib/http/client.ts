// 브라우저 전용 HTTP 클라이언트. 재시도는 react-query가 맡으므로 ky retry 는 끈다.

import { browserTimeZone, isValidTimeZone } from "@winning/core/time/zone.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { type Problem, problemSchema } from "@winning/shared/http/problem.js";
import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import ky, { isHTTPError, isNetworkError, isTimeoutError } from "ky";
import {
  currentEntry,
  endStudentEntry,
  prepareEntryRequest,
} from "@/lib/premium-entry/state";
import { supabase } from "@/lib/supabase";

interface ApiErrorInit {
  status: number | null;
  code: string;
  detail: string;
  title?: string;
  supportCode?: string | null;
  problem?: Problem;
}

/** 화면이 다루는 실패는 이 에러 하나뿐이다. status 가 null 이면 서버 응답이 없었다는 뜻이다. */
export class ApiError extends Error {
  readonly status: number | null;
  readonly code: string;
  readonly detail: string;
  readonly title?: string | undefined;
  readonly supportCode: string | null;
  readonly problem?: Problem | undefined;

  constructor(init: ApiErrorInit) {
    super(init.detail);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.detail = init.detail;
    this.title = init.title;
    this.supportCode = init.supportCode ?? null;
    this.problem = init.problem;
  }
}

/** 요청에 실을 수 있는 세션(user 와 access_token 이 둘 다 있음)의 토큰. 없으면 null 이다. */
async function currentAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const session = data?.session;
  return session?.user && session.access_token ? session.access_token : null;
}

/** 로그인 세션이 있는지 본다. 세션 없는 호출을 서버로 보내지 않으려는 가드가 쓴다. */
export async function hasSession(): Promise<boolean> {
  return (await currentAccessToken()) !== null;
}

export const api = ky.create({
  prefix: "/api",
  timeout: 15_000,
  retry: 0,
  hooks: {
    beforeRequest: [
      async ({ request }) => {
        // 세션이 없으면 헤더만 생략한다. 인증 여부 판단은 서버 몫이다.
        const token = await currentAccessToken();
        if (token) request.headers.set("Authorization", `Bearer ${token}`);

        // 호출부가 정한 값이 우선이다. 올바르지 않은 브라우저 값은 서버가 400 으로 막으므로 생략한다.
        const zone = browserTimeZone();
        if (!request.headers.has("X-Time-Zone") && isValidTimeZone(zone))
          request.headers.set("X-Time-Zone", zone);

        // 토큰을 기다린 뒤에 본다. 기다리는 사이에 진입 상태가 바뀔 수 있다.
        prepareEntryRequest(request);
      },
    ],
    beforeError: [
      ({ error }) => {
        if (isHTTPError(error)) {
          const parsed = problemSchema.safeParse(error.data);
          if (parsed.success) {
            const problem = parsed.data;
            // 지금 진입으로 보낸 요청에 대한 답일 때만 끝낸다. 앞 세션의 늦은 답은 버린다.
            if (
              problem.code === PROBLEM_CODE.PREMIUM_ENTRY_ENDED &&
              error.request.headers.get(PREMIUM_ENTRY_HEADER) ===
                currentEntry()?.sessionId
            )
              endStudentEntry();
            return new ApiError({
              status: error.response.status,
              code: problem.code,
              detail: problem.detail,
              title: problem.title,
              supportCode:
                problem.instance ?? error.response.headers.get("x-vercel-id"),
              problem,
            });
          }
          // 옛 에러 모양, HTML, 빈 바디는 상태 코드만 믿는다.
          return new ApiError({
            status: error.response.status,
            code: `HTTP_${error.response.status}`,
            detail: "요청을 처리하지 못했어요.",
            supportCode: error.response.headers.get("x-vercel-id"),
          });
        }
        if (isTimeoutError(error)) {
          return new ApiError({
            status: null,
            code: "TIMEOUT",
            detail: "요청이 시간 내에 끝나지 않았어요.",
          });
        }
        if (isNetworkError(error)) {
          return new ApiError({
            status: null,
            code: "NETWORK",
            detail: "네트워크에 연결하지 못했어요.",
          });
        }
        return error;
      },
    ],
  },
});
