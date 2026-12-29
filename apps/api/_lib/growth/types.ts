// 성장설계 공용 타입. 여러 모듈이 같은 유니온을 각자 정의하지 않도록 한곳에 둔다.

import type { Tables } from "@winning/core/db/database.types.js";
import type {
  surveyAnswersSchema,
  surveyPickSchema,
  surveyQuestionSchema,
  surveyValueSchema,
} from "@winning/shared/growth/survey.js";
import type { z } from "zod";
import type { AxisVerdict } from "#api/_lib/growth/axes.js";
import type { ConsistencyVerdict } from "#api/_lib/growth/consistency.js";
import type { ActivitySource } from "#api/_lib/growth/intake/collectSummary.js";
import type { Extracted } from "#api/_lib/growth/intake/extraction.js";
import type {
  NarrativeGrade,
  NarrativeStage,
  SectionBadge,
  SectionFormat,
} from "#api/_lib/growth/sections.js";

/** 등급 체계: 5등급제(2025학년도 이후 입학) / 9등급제(2024학년도 이전 입학) */
export type GradeSystem = "five" | "nine";

/** 학생 트랙 */
export type Track = "고1" | "고2" | "고3" | "졸업" | "N수";

/** 고등학교 학년 */
export type HighGrade = "고1" | "고2" | "고3";

/** 학기 키 */
export type SemesterKey =
  | "고1-1"
  | "고1-2"
  | "고2-1"
  | "고2-2"
  | "고3-1"
  | "고3-2";

/** 위닝 5축 */
export type Axis = "A" | "B" | "C" | "D" | "E";

export interface AxisEvaluation {
  axis: Axis;
  name: string;
  count: number;
  required: number;
  verdict: AxisVerdict;
  verdictLabel: string;
  guideline: string;
  optional: boolean;
  warning?: string;
  activityIds: string[];
}

export interface ValidationIssue {
  code: string;
  message: string;
  path?: string;
}

/** 섹션 항목 런타임 스키마. */
export interface SectionItem {
  id: string;
  title: string;
  format: SectionFormat;
  badge: SectionBadge;
  status: "ok" | "no_data";
  evidence_ids: string[];
  survey_refs?: number[];
  formula?: string;
  body: unknown;
  no_data_reason?: string;
}

export interface Narrative {
  theme: string;
  subthemes: { grade: NarrativeGrade; stage: NarrativeStage; text: string }[];
  previous?: { theme: string; issuedAt: string; reason: "career_change" };
}

export type PlanPeriod = "course_selection" | "semester" | "vacation";

export type PlanPriority = "required" | "recommended";

export type ExtractionParse =
  | { ok: true; extracted: Extracted }
  | { ok: false; reason: string; recordBook?: true };

export interface ConsistencyOutcome {
  percent: number | null;
  linked: number;
  total: number;
  formula: string;
  verdict: ConsistencyVerdict | null;
  verdictLabel: string | null;
  criteria: string;
  smallSample: boolean;
}

export type SurveyQuestion = z.output<typeof surveyQuestionSchema>;
export type SurveyPick = z.output<typeof surveyPickSchema>;
export type SurveyValue = z.output<typeof surveyValueSchema>;
/** null 값은 patch 에서 해당 문항 비우기를 뜻한다. */
export type SurveyAnswers = z.output<typeof surveyAnswersSchema>;

/** activity_records 행 중 집계에 필요한 열만 느슨하게 받는다. */
export type ActivityRow = Pick<
  Tables<"activity_records">,
  "id" | "subject_group" | "subject"
> & {
  source_program: ActivitySource;
  status: ActivityStatus;
  grade_label: "고1" | "고2" | "고3" | null;
  semester: 1 | 2 | null;
};

/** growth_reports 행의 느슨한 구조적 타입. 날짜는 ISO 문자열. */
export type GrowthReportRow = Pick<
  Tables<"growth_reports">,
  | "id"
  | "current_step"
  | "track"
  | "activity_ids"
  | "ledger_id"
  | "ledger_reversed_at"
  | "model_attempt_count"
  | "last_activity_at"
> & {
  status: "draft" | "in_progress" | "completed" | "archived";
  step_state: unknown;
  survey_answers: unknown;
  grade_inputs: unknown;
  issued_at: string;
};

export type ActivityStatus = "planned" | "draft" | "confirmed" | "final";
