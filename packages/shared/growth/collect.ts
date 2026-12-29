// POST /api/growth/collect 계약. action 네 갈래(summary, commit, upload-url, extract)의 요청과 응답 스키마.
// 업로드의 마임, 크기 규칙(415, 413)은 모양이 아니라 내용 규칙이라 서버 validateUploadRequest 가 따로 본다.

import { z } from "zod";
import {
  highGradeSchema,
  semesterKeySchema,
  trackSchema,
  uuidText,
} from "#shared/growth/contract.js";
import {
  firstYearSufficiencySchema,
  groupCountsSchema,
  sourceCountsSchema,
} from "#shared/growth/survey.js";

/** summary 와 commit 이 공유하는 집계 입력(서버가 읽는 모양). */
export type AggregateInput = Extract<
  z.output<typeof collectBody>,
  { action: "summary" | "commit" }
>;

const semesterNumberSchema = z.union([z.literal(1), z.literal(2)]);

export const currentSemesterSchema = z.object({
  grade: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  semester: semesterNumberSchema,
});

/** summary 와 commit 이 공유하는 집계 입력. 직접 입력 평균은 1~9 이고 null 은 비움이다. */
const aggregateShape = {
  track: trackSchema,
  directGrades: z
    .partialRecord(semesterKeySchema, z.number().min(1).max(9).nullable())
    .nullish()
    .transform((grades) => grades ?? null),
  current: currentSemesterSchema.optional(),
};

export const collectBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("summary"), ...aggregateShape }),
  z.object({ action: z.literal("commit"), ...aggregateShape }),
  z.object({
    action: z.literal("upload-url"),
    fileName: z.string(),
    mimeType: z.string(),
    byteSize: z.number(),
    gradeLabel: highGradeSchema,
    semester: semesterNumberSchema,
    /** 개인정보 수집 동의. 항상 true 여야 한다. */
    consent: z.literal(true),
  }),
  z.object({
    action: z.literal("extract"),
    uploadId: z.string().trim().pipe(uuidText),
  }),
]);

const sufficiencySchema = z.enum(["enough", "insufficient", "none"]);

export const semesterSummarySchema = z.object({
  key: semesterKeySchema,
  count: z.number(),
  sufficiency: sufficiencySchema,
  label: z.string(),
  notice: z.string().nullable(),
});

export const collectUploadSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  gradeLabel: highGradeSchema.nullable(),
  semester: semesterNumberSchema.nullable(),
  status: z.enum(["pending", "processing", "ok", "failed"]),
  /** 생활기록부로 막힌 행에만 있다. */
  reason: z.literal("RECORD_BOOK_DETECTED").optional(),
});

export const collectSummarySchema = z.object({
  range: z.object({
    semesters: z.array(semesterKeySchema),
    description: z.string(),
  }),
  omitted: z.object({ ids: z.array(z.string()), reasons: z.array(z.string()) }),
  bySource: sourceCountsSchema,
  byGroup: groupCountsSchema,
  semesters: z.array(semesterSummarySchema),
  firstYear: firstYearSufficiencySchema,
  uploadsPending: z.number(),
  uploads: z.array(collectUploadSchema),
  uploadQuotaBySemester: z.partialRecord(semesterKeySchema, z.number()),
  analysisActivityIds: z.array(z.string()),
  gradeInputs: z.object({
    system: z.enum(["five", "nine"]).nullable(),
    semesters: z.array(
      z.object({
        key: semesterKeySchema,
        average: z.number().nullable(),
        source: z.enum(["direct", "goal"]).nullable(),
      }),
    ),
    note: z.string().nullable(),
  }),
  monthlyPlan: z.boolean(),
  warnings: z.array(z.string()),
});

/** 활동 선택 화면용 활동 행(planned 제외). */
export const activityViewSchema = z.object({
  id: z.string(),
  source: z.enum(["performance", "deep", "self", "manual", "upload"]),
  status: z.enum(["planned", "draft", "confirmed", "final"]),
  gradeLabel: highGradeSchema.nullable(),
  semester: semesterNumberSchema.nullable(),
  subjectGroup: z.string().nullable(),
  subject: z.string().nullable(),
  topic: z.string().nullable(),
});

export const collectSummaryResponseSchema = z.object({
  reportId: z.string(),
  summary: collectSummarySchema,
  activities: z.array(activityViewSchema),
});

export const collectCommitResponseSchema = z.object({
  reportId: z.string(),
  summary: collectSummarySchema,
  committed: z.literal(true),
});

export const uploadUrlResponseSchema = z.object({
  uploadId: z.string(),
  bucket: z.string(),
  path: z.string(),
  token: z.string(),
  signedUrl: z.string(),
});

const extractedSchema = z.object({
  topic: z.string().nullable(),
  concept: z.string().nullable(),
  result: z.string().nullable(),
  limitation: z.string().nullable(),
});

export const extractResponseSchema = z.object({
  uploadId: z.string(),
  /** failed 도 HTTP 200 이다. 사유는 error 에 있다. */
  status: z.enum(["ok", "failed"]),
  extracted: extractedSchema.optional(),
  error: z.string().optional(),
  activityId: z.string().optional(),
});
