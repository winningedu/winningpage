import { z } from "zod";

export type ReportKind = z.output<typeof reportKindSchema>;
export type DirectionSourceType = z.output<typeof directionSourceTypeSchema>;
export type InquiryTrack = z.output<typeof inquiryTrackSchema>;
export type NaesinSubjectGroup = z.output<typeof naesinSubjectGroupSchema>;
export type SubjectGradeItem = z.output<typeof subjectGradeItemSchema>;
export type DirectionReportDocument = z.output<
  typeof directionReportDocumentSchema
>;

const reportKindSchema = z.enum(["naesin", "jungsi"]);
const directionSourceTypeSchema = z.enum(["intake", "naesin", "mogo"]);
const inquiryTrackSchema = z.enum(["과탐", "사탐", ""]);

const naesinSubjectGroupSchema = z.enum([
  "국어군",
  "수학군",
  "영어군",
  "사회·역사군",
  "과학군",
  "제2외국어군",
]);

const subjectGradeItemSchema = z.object({
  key: z.string(),
  label: z.string(),
  grade: z.number().nullable(),
  // 원점수 기록의 내신 카드에만 있다. 0~100 점이고 지난 리포트에는 없다.
  score: z.number().optional(),
  // 정시 카드 백분위 병기("백분위 88 · 3등급") 전용 — 원본에는 없는 필드.
  // 밴드·유형 판정에는 쓰지 않는다(등급만 쓴다, §4.2 그대로).
  percentile: z.number().nullable().optional(),
  track: inquiryTrackSchema.optional(),
  group: naesinSubjectGroupSchema.optional(),
  groupLabel: naesinSubjectGroupSchema.optional(),
});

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
      score: z.number().optional(),
      percentile: z.number().nullable(),
      pyramidLevel: z.number().nullable(),
      status: z.string(),
      direction: z.string(),
      books: z.array(z.string()),
    }),
  ),
});
