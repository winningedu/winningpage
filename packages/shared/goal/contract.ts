// 목표관리 학생, 학부모 라우트(/api/goal/*) 공통 계약. 관리자 라우트 계약은 admin-cuts.ts, admin-students.ts 다.

/**
 * 실패 code. 예전 본문의 reason 이 있으면 그 대문자가 code 이고 reason 은 확장 멤버로도 남는다.
 * 미결제 쓰기는 403 NO_ENTITLEMENT(확장 멤버 tenantReason), 그 밖은 상태별 공통 코드(packages/shared/http/codes.ts)다.
 */
export const GOAL_ERROR = {
  NO_ENTITLEMENT: "NO_ENTITLEMENT",
  NOT_ONBOARDED: "NOT_ONBOARDED",
  AWAITING_CUTS: "AWAITING_CUTS",
  ALREADY_ONBOARDED: "ALREADY_ONBOARDED",
  CUT_NOT_FOUND: "CUT_NOT_FOUND",
  RECORD_NOT_FOUND: "RECORD_NOT_FOUND",
  BEFORE_START_DATE: "BEFORE_START_DATE",
  NO_STUDY_TIME: "NO_STUDY_TIME",
  COOLDOWN: "COOLDOWN",
  NOT_LINKED: "NOT_LINKED",
} as const;
