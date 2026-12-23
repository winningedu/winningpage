// 성장설계 공통 계약. 여섯 라우트(survey, collect, report, reports, plan, plan/item)의 스키마가 함께 쓰는 열거형과 오류 코드.
// 응답 객체는 z.object 라 서버가 필드를 더해도 브라우저가 거절하지 않는다(모르는 필드는 버린다).

import { z } from "zod";
import { HIGH_GRADES } from "#shared/common/grades.js";

/** 요청 바디와 쿼리의 uuid. 예전 검증기와 같이 버전 비트는 보지 않는다. */
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuidText = z.string().regex(UUID_PATTERN);

export const GROWTH_ERROR = {
  INVALID_BODY: "INVALID_BODY",
  PLAN_NOT_FOUND: "PLAN_NOT_FOUND",
  ITEM_NOT_FOUND: "ITEM_NOT_FOUND",
  REPORT_NOT_FOUND: "REPORT_NOT_FOUND",
  REPORT_NOT_COMPLETED: "REPORT_NOT_COMPLETED",
  REPORT_NOT_LATEST: "REPORT_NOT_LATEST",
  REPORT_LOCKED: "REPORT_LOCKED",
  NOT_LINKED: "NOT_LINKED",
  CONFLICT: "CONFLICT",
} as const;

export const trackSchema = z.enum(["고1", "고2", "고3", "졸업", "N수"]);
export const highGradeSchema = z.enum(HIGH_GRADES);
export const semesterKeySchema = z.enum([
  "고1-1",
  "고1-2",
  "고2-1",
  "고2-2",
  "고3-1",
  "고3-2",
]);

export const reportStatusSchema = z.enum([
  "draft",
  "in_progress",
  "completed",
  "archived",
]);

export const planPeriodSchema = z.enum([
  "course_selection",
  "semester",
  "vacation",
]);
export const planPrioritySchema = z.enum(["required", "recommended"]);
export const planProgramSchema = z.enum(["school", "self", "deep"]);
export const planDoneSourceSchema = z.enum(["manual", "self", "deep"]);

/** 리포트 생성 단계 진행 한 줄. */
export const stepProgressSchema = z.object({
  step: z.number(),
  label: z.string(),
  status: z.enum(["pending", "running", "ok", "failed"]),
  attempts: z.number(),
});
