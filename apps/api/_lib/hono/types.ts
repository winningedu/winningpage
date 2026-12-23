// Hono 인증 미들웨어(admin.ts, user.ts, console.ts, public.ts)가 함께 쓰는 서버 타입.

export interface RouteOptions {
  /** 미처리 예외(500) 응답 문구. 라우트마다 다르다. */
  unhandledMessage: string;
  /** console.error 라벨(응답 바디에는 영향 없음). */
  logLabel: string;
  /** 인증보다 먼저 거는 응답 헤더. 401, 403 같은 오류 응답에도 실린다. */
  headers?: Record<string, string>;
}
