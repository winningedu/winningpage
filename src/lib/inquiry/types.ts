// 심화탐구 브라우저 타입. 계약 타입(열거값, 뷰, 요청, 응답)은 shared/inquiry 의 zod 스키마에서 오고 서버와 같은 정의를 쓴다.
// 이 파일은 그 타입을 한곳에서 다시 내보내고 브라우저만 쓰는 타입을 둔다. src 에서 api/ 를 직접 import 하지 않는다.

export type {
  AssetsBody,
  AssetsResponse,
} from "../../../shared/inquiry/assets.js";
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
} from "../../../shared/inquiry/contract.js";
export type {
  EvaluateBody,
  EvaluateResponse,
} from "../../../shared/inquiry/evaluate-report.js";
export type {
  FinalizeBody,
  FinalizeResponse,
} from "../../../shared/inquiry/finalize.js";
export type {
  PlanReportBody,
  PlanReportResponse,
} from "../../../shared/inquiry/plan-report.js";
export type {
  RecommendBody,
  RecommendResponse,
} from "../../../shared/inquiry/recommend-topics.js";
export type {
  ArchivedItem,
  OpenItem,
  ReportsDetailResponse,
  ReportsListItem,
  ReportsListResponse,
} from "../../../shared/inquiry/reports.js";
export type {
  SessionBody,
  SessionResponse,
} from "../../../shared/inquiry/session.js";
export type {
  SubmissionBody,
  SubmissionResponse,
} from "../../../shared/inquiry/submission.js";

/** 빈틈 후보(No.34, 35). source 는 어느 답변에서 나온 추정인지. */
export interface GapCandidate {
  id: string;
  text: string;
  /** 근거 문항 번호 1~7. */
  source: number;
}
