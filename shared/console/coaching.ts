// GET /api/console/coaching 계약. W9 개인종합코칭 화면이 학생 한 명의 코칭 결과를 읽는다.
// 서비스 키는 코칭 아래 라우트(서비스 상세, 리포트 보기)도 함께 쓴다.

import { z } from "zod";

export type ServiceKey = z.output<typeof serviceKeySchema>;
export type Coaching = z.output<typeof coachingResponseSchema>;
export type Axis = z.output<typeof axisSchema>;
export type Signal = z.output<typeof signalSchema>;
export type Target = z.output<typeof targetSchema>;
export type ServiceCard = z.output<typeof serviceCardSchema>;

export const serviceKeySchema = z.enum([
  "diagnosis",
  "goal",
  "growth",
  "performance",
  "selfeval",
  "inquiry",
]);

export const coachingQuerySchema = z.object({
  studentId: z.string().min(1),
});

const verdictSchema = z.object({
  level: z.enum(["good", "caution", "risk", "no_data"]),
  reason: z.string().optional(),
});

export const signalSchema = z.enum([
  "focus",
  "caution",
  "insufficient",
  "stable",
]);

const targetSchema = z.object({
  university: z.string(),
  department: z.string(),
  /** 수시 확률(정수 %). 산출 전이면 null. */
  probability: z.number().nullable(),
});

const axisSchema = z.object({
  key: z.string(),
  name: z.string(),
  score: z.number().nullable(),
  status: z.enum(["scored", "not_used", "before_eval"]),
  missingServices: z.array(z.string()),
});

const highlightSchema = z
  .object({ name: z.string(), score: z.number() })
  .nullable();

const competencySchema = z.object({
  key: z.string(),
  name: z.string(),
  score: z.number().nullable(),
  basisUsed: z.number(),
  basisTotal: z.number(),
  evidence: z.array(z.string()),
  fallback: z.string().optional(),
});

const goalOpinionSchema = z.object({
  summary: z.string(),
  details: z
    .object({
      recordFlow: z.string(),
      weekdayPattern: z.string(),
      distractions: z.string(),
      questions: z.array(z.string()),
    })
    .nullable(),
});

const coachingTextSchema = z.object({
  priorityTask: z.string().nullable(),
  points: z.array(z.string()),
  gradeInputCheck: z.string().nullable(),
  competencyGap: z.string().nullable(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  careerPlan: z
    .array(z.object({ label: z.string(), items: z.array(z.string()) }))
    .nullable(),
  studyMethods: z.array(z.string()),
  goalOpinion: goalOpinionSchema.nullable(),
});

const serviceCardSchema = z.object({
  service: serviceKeySchema,
  name: z.string(),
  state: z.enum(["using", "not_joined", "no_goal"]),
  chip: z.string(),
  tone: z.enum(["neutral", "success", "warning"]),
  value: z.string(),
  detail: z.string(),
});

export const coachingResponseSchema = z.object({
  text: coachingTextSchema,
  serviceCards: z.array(serviceCardSchema),
  student: z.object({
    id: z.string(),
    name: z.string(),
    grade: z.string().nullable(),
    groupName: z.string().nullable(),
    className: z.string().nullable(),
    number: z.number().nullable(),
    homeroomName: z.string().nullable(),
    servicesUsed: z.number(),
    services: z.record(serviceKeySchema, z.enum(["using", "not_joined"])),
    targets: z
      .object({
        ideal: targetSchema.nullable(),
        min: targetSchema.nullable(),
      })
      .nullable(),
    /** profiles.last_seen_at 그대로(ISO). 기록이 없으면 null. */
    lastSeenAt: z.string().nullable(),
  }),
  verdicts: z.object({
    execution: verdictSchema,
    learning: verdictSchema,
    linkage: verdictSchema,
  }),
  signal: signalSchema,
  signalSubLine: z.string(),
  coachingType: z.object({ code: z.string(), name: z.string() }),
  summary: z.string(),
  axes: z.array(axisSchema),
  highlights: z.object({
    strongest: highlightSchema,
    weakest: highlightSchema,
  }),
  competencies: z.array(competencySchema),
  /** 이번 주 목표 설정일 수, 달성일 수, 달성율. 목표관리를 쓰지 않거나 읽지 못하면 null. */
  goalWeek: z
    .object({
      setDays: z.number(),
      metDays: z.number(),
      achievementPct: z.number().nullable(),
    })
    .nullable(),
  diagnosisUrgency: z.enum(["very_high", "high", "mid", "low"]).nullable(),
});
