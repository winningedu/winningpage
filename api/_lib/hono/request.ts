// Fetch 요청을 기존 서버 헬퍼가 읽는 모양으로 바꾼다.

import type { Context } from "hono";

/** Fetch 헤더를 소문자 키 객체로. 기존 헬퍼(getBearerToken, readTimeZone, resolveAdmin)가 이 모양을 읽는다. */
export function nodeHeaders(c: Context): Record<string, string> {
  return Object.fromEntries(c.req.raw.headers.entries());
}

/** 요청 주소에서 origin 과 쿼리를 뗀 원문 경로. defineHandler 의 req.url.split("?")[0] 과 같은 값이다. */
export function rawPath(c: Context): string {
  const url = c.req.url;
  const start = url.indexOf("/", url.indexOf("://") + 3);
  return (start === -1 ? "/" : url.slice(start)).split("?")[0] ?? "/";
}

// Vercel 은 rewrite 뒤에도 원래 요청 주소를 req.url 에 남긴다.
// 라우트 키는 정규화 없이 원문 그대로 뽑는다. new URL 로 풀면 `..` 접기, 역슬래시 변환,
// 절대 주소 허용 때문에 `/api/goal/../x` 가 x 핸들러에 닿아 경로 기반 방화벽 규칙을 우회할 수 있다.
// 그래서 빈 구간, `.`, `..`, 역슬래시, `%` 가 있으면 라우트 조회 없이 404 로 거절한다.
// 대괄호도 거절한다. 원문 `[key]` 가 패턴 키와 정확히 맞아 쿼리스트링 값이 경로 값 행세를 하는 것을 막는다.
export const rawRouteKey = (url: string | undefined): string | undefined => {
  const [target = ""] = (url ?? "").split(/[?#]/);
  if (!target.startsWith("/api/") || /[\\%[\]]/.test(target)) return undefined;
  const key = target.slice("/api/".length).replace(/\/+$/, "");
  const invalid = key
    .split("/")
    .some((segment) => segment === "" || segment === "." || segment === "..");
  return invalid ? undefined : key;
};
