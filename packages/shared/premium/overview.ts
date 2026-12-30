// 학생종합현황표 응답. 콘솔과 회원 화면이 같은 모양을 쓴다.

import { z } from "zod";
import { coachingResponseSchema } from "#shared/console/coaching.js";
import { serviceKeySchema } from "#shared/console/students.js";
import { premiumMaterialSummarySchema } from "#shared/premium/rounds.js";
import { serviceProgressSchema } from "#shared/premium/serviceProgress.js";

export type OverviewSheet = z.output<typeof overviewSheetSchema>;
export type OverviewCoaching = NonNullable<OverviewSheet["coaching"]>;

export const consoleOverviewQuerySchema = z.object({
  studentId: z.guid(),
});

/** 학생 본인은 studentId 를 비운다. */
export const memberOverviewQuerySchema = z.object({
  studentId: z.guid().optional(),
});

const studyDaySchema = z.object({
  date: z.string(),
  weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
  hours: z.number(),
});

const studyTimeSchema = z.object({
  /** 오늘을 뺀 최근 7일(학생 시간대), 오래된 날부터. */
  days: z.array(studyDaySchema),
  totalHours: z.number(),
  averageHours: z.number(),
  /** 최소 목표를 채운 날. 이 7일에 목표가 하나도 없으면 null. */
  metDays: z.number().nullable(),
  /** 이 7일의 목표 설정일 수(월~토, 최대 6). 달성 일수의 분모다. */
  setDays: z.number(),
});

const progressSchema = z.object({
  doneCount: z.number(),
  services: z.record(serviceKeySchema, serviceProgressSchema),
});

/** 개인종합코칭 가운데 학생과 계약 학부모에게 보이는 것만. 선생님용 상담 문구와 판정은 없다. */
const memberCoachingSchema = coachingResponseSchema
  .pick({ summary: true, axes: true, highlights: true, serviceCards: true })
  .extend({
    ...coachingResponseSchema.shape.text.pick({
      priorityTask: true,
      strengths: true,
      weaknesses: true,
      careerPlan: true,
      studyMethods: true,
    }).shape,
    competencies: z.array(
      coachingResponseSchema.shape.competencies.element.omit({
        evidence: true,
        fallback: true,
      }),
    ),
  });

export const overviewSheetSchema = z.object({
  student: z.object({
    name: z.string(),
    loginId: z.string().nullable(),
    grade: z.string().nullable(),
  }),
  /** 종료일은 0. 지정 기록이 없거나, 학생과 학부모에게 아직 보이지 않으면 null. */
  dday: z.number().nullable(),
  // 선택 동의가 없는 계약 학부모의 응답에는 아래 칸이 아예 없다.
  progress: progressSchema.optional(),
  /** 학생 시간대를 모르면 null. */
  studyTime: studyTimeSchema.nullable().optional(),
  /** 지금 학년도의 자료함 요약. */
  materials: premiumMaterialSummarySchema.optional(),
  /** 학생 본인과 계약 학부모에게만. */
  coaching: memberCoachingSchema.optional(),
});
