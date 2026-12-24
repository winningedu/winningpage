// GET /api/console/students 계약(W6 학생 관리). 목록 쿼리와 쪽 번호 쿼리(다른 목록 라우트도 같이 쓴다), 서비스 키, 학생 한 줄, 응답.
// 쪽 번호는 page 기본 1, pageSize 기본 50 에 최대 50 이다. 형식이 틀리면 400 이다.

import { z } from "zod";
import {
  premiumStudentSchema,
  serviceProgressSchema,
} from "#shared/premium/serviceProgress.js";

export type PageQuery = z.output<typeof pageQuerySchema>;
export type ServiceKey = z.output<typeof serviceKeySchema>;
export type SpecialReason = z.output<typeof specialReasonSchema>;
export type StudentRow = z.output<typeof studentRowSchema>;
export type StudentListResponse = z.output<typeof studentListResponseSchema>;

export const PAGE_SIZE_DEFAULT = 50;
export const PAGE_SIZE_MAX = 50;

const positiveInt = z.string().regex(/^[1-9]\d*$/);

export const pageQuerySchema = z.object({
  page: positiveInt
    .optional()
    .transform((value) => (value === undefined ? 1 : Number(value))),
  pageSize: positiveInt
    .optional()
    .transform((value) =>
      Math.min(
        value === undefined ? PAGE_SIZE_DEFAULT : Number(value),
        PAGE_SIZE_MAX,
      ),
    ),
});

export const serviceKeySchema = z.enum([
  "diagnosis",
  "goal",
  "growth",
  "performance",
  "selfeval",
  "inquiry",
]);

export const urgencySchema = z.enum(["low", "mid", "high", "very_high"]);

const specialReasonSchema = z.enum([
  "low_rate",
  "inactive",
  "urgency",
  "feedback_wait",
  "manual",
]);

export const studentsQuerySchema = pageQuerySchema.extend({
  tab: z.enum(["all", "none", ...serviceKeySchema.options]).optional(),
  special: z.string().optional(),
  grade: z.string().optional(),
  groupId: z.string().optional(),
  classId: z.string().optional(),
  q: z.string().optional(),
  /** 프리미엄 기관만 거른다. */
  serviceStatus: serviceProgressSchema.optional(),
});

const studentRowSchema = z.object({
  /** 가입하지 않은 학생의 명단 줄(미회원가입). studentId 는 실제 학생 id 가 아니라 상세, 편집으로 가지 않는다. */
  pending: z.boolean().optional(),
  studentId: z.string(),
  displayName: z.string(),
  joinedAt: z.string().nullable(),
  grade: z.string().nullable(),
  groupId: z.string().nullable(),
  groupName: z.string().nullable(),
  classId: z.string().nullable(),
  className: z.string().nullable(),
  number: z.number().nullable(),
  /** 주 학급 밖의 추가 반. 없으면 빈 배열. */
  extraClasses: z.array(
    z.object({ classId: z.string(), className: z.string() }),
  ),
  services: z.record(serviceKeySchema, z.boolean()),
  serviceCount: z.number(),
  urgency: urgencySchema.nullable(),
  weeklyGoalRate: z.number().nullable(),
  weeklyGoalLevel: z.enum(["low", "mid", "high"]).nullable(),
  specialReasons: z.array(specialReasonSchema),
  canEdit: z.boolean(),
  enrollmentVersion: z.number(),
  /** 프리미엄 기관의 재학생 줄에만 있다. */
  premium: premiumStudentSchema.optional(),
});

export const studentListResponseSchema = z.object({
  total: z.number(),
  /** 필터 없이 범위 안의 학생 수. "학생 없음"과 "조건에 맞는 학생 없음"을 가른다. */
  scopeTotal: z.number(),
  page: z.number(),
  pageSize: z.number(),
  pageCount: z.number(),
  orgType: z.string().nullable(),
  specialExecRatePct: z.number(),
  specialInactiveDays: z.number(),
  specialFeedbackWaitDays: z.number(),
  items: z.array(studentRowSchema),
});
