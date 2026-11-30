// 콘솔 계약의 공통 층: 서버(api/_lib/console, api/_routes/console)와 브라우저(src/pages/console)가 함께 쓰는 도메인 problem code.
// 요청, 응답 스키마는 경로별 파일(me.ts 등)에 둔다.

/** 콘솔 인증 미들웨어(api/_lib/hono/console.ts)의 403 code. 공통 코드는 shared/http/codes.ts 다. */
export const CONSOLE_ERROR = {
  NOT_CONSOLE: "NOT_CONSOLE",
  MUST_CHANGE_PASSWORD: "MUST_CHANGE_PASSWORD",
  NOT_SCHOOL_ADMIN: "NOT_SCHOOL_ADMIN",
  READ_ONLY_PROXY: "READ_ONLY_PROXY",
  TENANT_NOT_FOUND: "TENANT_NOT_FOUND",
  INVALID: "INVALID",
  LOCKED: "LOCKED",
  NOT_REQUIRED: "NOT_REQUIRED",
  PASSWORD_SAME_AS_CURRENT: "PASSWORD_SAME_AS_CURRENT",
  PASSWORD_SAME_AS_TEMP: "PASSWORD_SAME_AS_TEMP",
  SESSION_CHANGED: "SESSION_CHANGED",
  ALREADY_CONFIRMED: "ALREADY_CONFIRMED",
  INFO_CHANGED: "INFO_CHANGED",
} as const;

/** 교사 메모 라우트(api/_routes/console/memos.ts)의 도메인 code. 공통 코드는 shared/http/codes.ts 다. */
export const MEMO_ERROR = {
  IDEMPOTENCY_KEY_MISMATCH: "IDEMPOTENCY_KEY_MISMATCH",
} as const;

/** 코칭 리포트 보기(api/_routes/console/coaching/report.ts)와 서비스 상세(service.ts)의 404 code. */
export const COACHING_ERROR = {
  NO_REPORT: "NO_REPORT",
  SERVICE_NOT_USED: "SERVICE_NOT_USED",
} as const;

/** 교사 관리 라우트(api/_routes/console/teachers)가 직접 던지는 code. DB 규칙 위반 code 는 api/_lib/console/teacherAccounts.ts 가 매긴다. */
export const TEACHER_ERROR = {
  BAD_REQUEST: "BAD_REQUEST",
  SELF_CHANGE: "SELF_CHANGE",
  ACCOUNT_EXISTS: "ACCOUNT_EXISTS",
  NO_ACCOUNT: "NO_ACCOUNT",
  PASSWORD_ALREADY_SET: "PASSWORD_ALREADY_SET",
  SEND_NOT_FAILED: "SEND_NOT_FAILED",
  PHONE_IN_USE: "PHONE_IN_USE",
  REQUEST_ID_IN_USE: "REQUEST_ID_IN_USE",
  IDEMPOTENCY_KEY_MISMATCH: "IDEMPOTENCY_KEY_MISMATCH",
  IN_PROGRESS: "IN_PROGRESS",
} as const;
