import { z } from "zod";

const reportKindSchema = z.enum(["naesin", "jungsi"]);
export type ReportKind = z.output<typeof reportKindSchema>;
const directionSourceTypeSchema = z.enum(["intake", "naesin", "mogo"]);
export type DirectionSourceType = z.output<typeof directionSourceTypeSchema>;
const inquiryTrackSchema = z.enum(["과탐", "사탐", ""]);
export type InquiryTrack = z.output<typeof inquiryTrackSchema>;

const naesinSubjectGroupSchema = z.enum([
  "국어군",
  "수학군",
  "영어군",
  "사회·역사군",
  "과학군",
  "제2외국어군",
]);
export type NaesinSubjectGroup = z.output<typeof naesinSubjectGroupSchema>;

const subjectGradeItemSchema = z.object({
  key: z.string(),
  label: z.string(),
  grade: z.number().nullable(),
  // 정시 카드 백분위 병기("백분위 88 · 3등급") 전용 — 원본에는 없는 필드.
  // 밴드·유형 판정에는 쓰지 않는다(등급만 쓴다, §4.2 그대로).
  percentile: z.number().nullable().optional(),
  track: inquiryTrackSchema.optional(),
  group: naesinSubjectGroupSchema.optional(),
  groupLabel: naesinSubjectGroupSchema.optional(),
});
export type SubjectGradeItem = z.output<typeof subjectGradeItemSchema>;

/** goal_direction_reports.payload 를 읽는 자리에서 쓰는 검증기. 타입은 여기서 나온다. */
export const directionReportDocumentSchema = z.object({
  kind: reportKindSchema,
  sourceType: directionSourceTypeSchema,
  sourceLabel: z.string(),
  generatedAt: z.string(),
  scaleMax: z.union([z.literal(5), z.literal(9)]),
  overallAverage: z.number().nullable(),
  subjectAverage: z.array(subjectGradeItemSchema),
  studentType: z.object({ title: z.string(), summary: z.string() }),
  subjectReports: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      grade: z.number().nullable(),
      percentile: z.number().nullable(),
      pyramidLevel: z.number().nullable(),
      status: z.string(),
      direction: z.string(),
      books: z.array(z.string()),
    }),
  ),
});
export type DirectionReportDocument = z.output<
  typeof directionReportDocumentSchema
>;
