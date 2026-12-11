// GET, POST /api/growth/survey 계약. GET 은 시작 화면과 학생 조사 화면에 필요한 데이터를 한 번에 주고,
// POST 는 문항별 자동 저장이다. student_profiles 와 AI 가 만든 본문은 느슨하게 둔다.

import { z } from "zod";
import { highGradeSchema, uuidText } from "#shared/growth/contract.js";

const surveyKindSchema = z.enum([
  "text",
  "choice",
  "multi",
  "department",
  "universities",
]);

export const surveyQuestionSchema = z.object({
  key: z.string(),
  group: z.string(),
  kind: surveyKindSchema,
  options: z.array(z.string()).readonly().optional(),
});

export const surveyPickSchema = z.object({
  name: z.string(),
  source: z.enum(["diagnosis", "activity", "manual", "search"]).optional(),
  custom: z.boolean().optional(),
});

export const surveyValueSchema = z.union([
  z.string(),
  z.array(z.string()),
  surveyPickSchema,
  z.array(surveyPickSchema),
]);

/** null 값은 해당 문항 비우기를 뜻한다. */
export const surveyAnswersSchema = z.record(
  z.string(),
  surveyValueSchema.nullable(),
);

/** POST 바디. 문항 키와 값의 규칙은 서버 validateSurveyPatch 가 따로 본다. */
export const surveyPostBody = z.object({
  /** 생략하면 미완 회차를 쓰고, 없으면 첫 저장 때 만든다. */
  reportId: z.string().trim().pipe(uuidText).optional(),
  answers: z.record(z.string(), z.unknown()),
});

export const surveyEntitlementSchema = z.object({
  hasAccess: z.boolean(),
  quotaTotal: z.number().nullable(),
  quotaRemaining: z.number().nullable(),
  planEndsAt: z.string().nullable(),
  planLabel: z.string().nullable(),
  /** 스쿨멘토에서만 있다. 기관 거부 사유(한도 소진 포함), 허용이면 null. */
  tenantReason: z.string().nullable().optional(),
});

/** goal_students 에서 만든 학생 프로필 초기값. 진로는 목표관리에 없어 채우지 않는다. */
export const profileInitialSchema = z.object({
  department: z.string().optional(),
  universities: z.array(z.string()).optional(),
  grade: highGradeSchema.optional(),
  schoolType: z.string().optional(),
  source: z.literal("goal"),
});

export const resumePhaseSchema = z.enum([
  "survey",
  "collect",
  "generating",
  "report",
  "plan",
]);

/** 미완(draft, in_progress) 회차 요약. 시작 화면, 사이드바, 학생 조사 복원이 함께 쓴다. */
export const openReportSchema = z.object({
  id: z.string(),
  status: z.enum(["draft", "in_progress"]),
  /** 0 이면 4단계(리포트 생성) 전, 0 보다 크면 생성이 시작돼 설문이 잠긴다. */
  currentStep: z.number(),
  track: z.string().nullable(),
  answered: z.number(),
  total: z.number(),
  /** 저장된 설문 답 본문. 학생 조사 화면 복원용. */
  answers: z.record(z.string(), z.unknown()),
  lastActivityAt: z.string(),
  startedAt: z.string(),
  resume: z.object({ resumeStep: z.number(), phase: resumePhaseSchema }),
  card: z.object({
    startedAt: z.string(),
    lastSavedAt: z.string(),
    stepLabel: z.string(),
  }),
});

const sufficiencySchema = z.enum(["enough", "insufficient", "none"]);

export const sourceCountsSchema = z.object({
  performance: z.number(),
  self: z.number(),
  deep: z.number(),
  manual: z.number(),
  upload: z.number(),
  total: z.number(),
});

export const groupCountsSchema = z.object({
  curricular: z.number(),
  extracurricular: z.number(),
  unclassified: z.number(),
});

export const firstYearSufficiencySchema = z.object({
  count: z.number(),
  level: sufficiencySchema,
  label: z.string(),
});

/** 시작 화면용 활동 개요. */
export const activityOverviewSchema = z.object({
  total: z.number(),
  bySource: sourceCountsSchema,
  byGroup: groupCountsSchema,
  firstYear: firstYearSufficiencySchema,
});

export const surveyBootstrapResponseSchema = z.object({
  questions: z.array(surveyQuestionSchema).readonly(),
  entitlement: surveyEntitlementSchema,
  /** student_profiles 행. 없으면 null. */
  profile: z.record(z.string(), z.unknown()).nullable(),
  profileInitial: profileInitialSchema.nullable(),
  openReport: openReportSchema.nullable(),
  activityOverview: activityOverviewSchema,
  reports: z.array(
    z.object({
      id: z.string(),
      issuedAt: z.string(),
      track: z.string().nullable(),
    }),
  ),
  archivedCount: z.number(),
  prefill: z.object({
    survey: z
      .object({
        q5: z.unknown().optional(),
        q10: z.unknown().optional(),
        q11: z.unknown().optional(),
        q24: z.unknown().optional(),
        filledFrom: z.literal("diagnosis"),
      })
      .nullable(),
    autoFilled: z.object({
      favoriteSubjects: z.array(z.string()),
      books: z.array(z.string()),
    }),
    previousAnswers: z.unknown(),
  }),
  promotion: z
    .object({
      propose: z.boolean(),
      next: z
        .object({
          grade: z.union([z.literal(2), z.literal(3)]),
          semester: z.literal(1),
        })
        .nullable(),
    })
    .nullable(),
});

export const surveySaveResponseSchema = z.object({
  reportId: z.string(),
  answered: z.number(),
  total: z.number(),
  savedAt: z.string(),
});
