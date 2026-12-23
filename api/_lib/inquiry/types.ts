// 심화탐구 공용 타입. 여러 모듈이 같은 유니온을 각자 정의하지 않도록 한곳에 둔다. 계약 타입은 packages/shared/inquiry/contract.ts 의 zod 스키마에서 온다.
// 명세 v7.1 번호를 주석에 적는다(docs/deep-inquiry-dev-plan.md 와 같은 번호).

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import type {
  Area,
  AssetKind,
  Fit,
  GenerationMode,
  GradeLabel,
  InterviewAnswers,
  LinkageType,
  LinkKind,
  Reliability,
  SectionId,
  Semester,
  SessionStatus,
  SubmissionLabel,
  TopicDetail,
  ValidationIssue,
} from "@winning/shared/inquiry/contract.js";
import type {
  ArchivedItem,
  OpenItem,
  ReportsListItem,
} from "@winning/shared/inquiry/reports.js";
import type { callText } from "#api/_lib/ai/gemini.js";

export type {
  ActivityFields,
  Area,
  AssetInput,
  AssetKind,
  AssetView,
  CoreErrorId,
  CoreErrorResult,
  DesignReport,
  DesignView,
  EvaluationReport,
  EvaluationView,
  FinalizePreview,
  Fit,
  FixItem,
  GenerationFailureExtra,
  GenerationMode,
  GenerationState,
  GradeLabel,
  GrowthHandoff,
  HandoffView,
  InterviewAnswers,
  InterviewEnding,
  InterviewSourceType,
  InterviewTaskType,
  Level,
  LinkageType,
  LinkKind,
  ModeState,
  QuotaView,
  RecordCandidate,
  Reliability,
  RubricItemId,
  RubricItemResult,
  ScreenStep,
  SearchPlanRow,
  SectionGroup,
  SectionId,
  SectionPlan,
  Semester,
  SessionInfo,
  SessionStatus,
  SessionView,
  SourceCheck,
  SourceStatus,
  SourceTableRow,
  Stage,
  SubmissionLabel,
  SubmissionSections,
  SubmissionView,
  TopicDetail,
  TopicView,
  ValidationIssue,
} from "@winning/shared/inquiry/contract.js";
export type { ArchivedItem, OpenItem, ReportsListItem };

/** 서비스 롤 DB 클라이언트. */
export type Db = SupabaseClient;

/** 생성 응답 status 허용값(No.122). */
export type ResponseStatus =
  | "ok"
  | "provisional"
  | "needs_selection"
  | "needs_evidence";

export interface Topic {
  idx: 1 | 2 | 3;
  linkKind: LinkKind;
  linkageType: LinkageType;
  fit: Fit;
  detail: TopicDetail;
}

/** inquiry_sessions 행에서 뷰에 쓰는 컬럼. 좁힌 컬럼은 DB check 제약이 값을 지킨다. */
export type SessionRow = Pick<
  Tables<"inquiry_sessions">,
  | "id"
  | "career"
  | "subject"
  | "activity_name"
  | "growth_report_id"
  | "plan_item_id"
  | "reply_pending"
  | "selected_topic_id"
  | "design_report_id"
  | "latest_evaluation_id"
  | "final_report_id"
  | "generation_state"
  | "topic_round_count"
  | "evaluation_count"
  | "last_activity_at"
  | "completed_at"
> & {
  status: SessionStatus;
  grade_label: GradeLabel | null;
  semester: Semester | null;
  area: Area;
};

/** inquiry_assets 행. 좁힌 컬럼은 DB check 제약이 값을 지킨다. */
export type AssetRow = Pick<
  Tables<"inquiry_assets">,
  "id" | "position" | "activity_record_id" | "gaps" | "oneline_text"
> & {
  kind: AssetKind;
  reliability: Reliability;
  interview_answers: InterviewAnswers | null;
};

/** inquiry_topics 행. detail 은 서버가 검증해 저장한 TopicDetail 이다. */
export type TopicRow = Pick<
  Tables<"inquiry_topics">,
  "id" | "round" | "selected"
> & {
  idx: 1 | 2 | 3;
  link_kind: LinkKind;
  linkage_type: LinkageType;
  fit: Fit;
  detail: TopicDetail;
};

/** inquiry_submissions 행. */
export type SubmissionRow = Pick<
  Tables<"inquiry_submissions">,
  "id" | "revision" | "sections" | "is_draft" | "updated_at"
> & {
  char_counts: Record<SectionId, number>;
};

/** inquiry_reports 행(design, evaluation, final 공통). sections 는 report_type 마다 모양이 다르다. */
export type ReportRow = Pick<
  Tables<"inquiry_reports">,
  | "id"
  | "report_type"
  | "topic_id"
  | "submission_id"
  | "sections"
  | "score"
  | "created_at"
> & {
  label: SubmissionLabel | null;
};

/** activity_records 에서 출발 활동 후보에 쓰는 컬럼. */
export type RecordRow = Pick<
  Tables<"activity_records">,
  | "id"
  | "source_program"
  | "status"
  | "grade_label"
  | "semester"
  | "subject_group"
  | "subject"
  | "topic"
  | "concept"
  | "limitation"
  | "confirmed_at"
  | "created_at"
>;

/** growth_reports 에서 수신 조립에 쓰는 컬럼. */
export type GrowthReportRow = Pick<
  Tables<"growth_reports">,
  | "id"
  | "status"
  | "issued_at"
  | "narrative_theme"
  | "grade_subthemes"
  | "stage"
  | "axis_scores"
  | "signals"
>;

/** growth_plan_items 에서 과제 매칭에 쓰는 컬럼. */
export type PlanItemRow = Pick<
  Tables<"growth_plan_items">,
  "id" | "program" | "status" | "title" | "description" | "category" | "axis"
>;

export type PrecheckResult =
  | { ok: true }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      extra?: Record<string, unknown>;
    };

export interface GenerationSpec<TParsed, TSaved> {
  mode: GenerationMode;
  /** 선행 조건 검사(gateFor 와 mode 별 상한). 실패면 러너가 그 오류를 그대로 돌려준다. */
  precheck: () => PrecheckResult;
  prompt: PromptBundle;
  validate: (
    value: unknown,
  ) => { ok: true; value: TParsed } | { ok: false; issues: ValidationIssue[] };
  /** 재요청 프롬프트. truncated 면 TRUNCATED_RETRY_NOTE, 아니면 buildRetryNote(issues) 를 user 끝에 붙인다. */
  retryPrompt: (issues: ValidationIssue[], truncated: boolean) => PromptBundle;
  /** 검증 통과분 저장(service_role insert, 세션 포인터와 current_step 갱신). 실패는 fatal. */
  persist: (value: TParsed, attempts: number) => Promise<TSaved>;
}

export type ResponseSchema = NonNullable<
  NonNullable<Parameters<typeof callText>[2]>["responseSchema"]
>;

export interface PromptBundle {
  system: string;
  user: string;
  responseSchema: ResponseSchema;
  maxOutputTokens: number;
}

/** 관리자 세션 목록이 읽는 inquiry_sessions 컬럼. */
export type SessionListRow = Pick<
  Tables<"inquiry_sessions">,
  | "id"
  | "profile_id"
  | "status"
  | "current_step"
  | "subject"
  | "activity_name"
  | "selected_topic_id"
  | "completed_at"
  | "last_activity_at"
  | "ledger_id"
  | "ledger_reversed_at"
  | "generation_state"
  | "evaluation_count"
  | "topic_round_count"
> & { area: Area };
