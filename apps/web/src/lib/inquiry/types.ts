// 심화탐구 브라우저 타입. 계약 타입(열거값, 뷰, 요청, 응답)은 packages/shared/inquiry 의 zod 스키마에서 오고 서버와 같은 정의를 쓴다.
// 이 파일은 그 타입을 한곳에서 다시 내보내고 브라우저만 쓰는 타입을 둔다. src 에서 api/ 를 직접 import 하지 않는다.

export type {
  AssetsBody,
  AssetsResponse,
} from "@winning/shared/inquiry/assets.js";
export type {
  ActivityFields,
  Area,
  AssetInput,
  AssetView,
  CoreErrorId,
  DesignView,
  EvaluationReport,
  EvaluationView,
  FinalizePreview,
  Fit,
  FixItem,
  GradeLabel,
  HandoffView,
  InterviewAnswers,
  InterviewEnding,
  InterviewSourceType,
  InterviewTaskType,
  Level,
  LinkKind,
  QuotaView,
  RecordCandidate,
  Reliability,
  RubricItemId,
  RubricItemResult,
  ScreenStep,
  SectionGroup,
  SectionId,
  Semester,
  SessionInfo,
  SessionStatus,
  SessionView,
  SourceCheck,
  Stage,
  SubmissionLabel,
  SubmissionSections,
  SubmissionView,
  TopicView,
} from "@winning/shared/inquiry/contract.js";
export type {
  EvaluateBody,
  EvaluateResponse,
} from "@winning/shared/inquiry/evaluate-report.js";
export type {
  FinalizeBody,
  FinalizeResponse,
} from "@winning/shared/inquiry/finalize.js";
export type {
  PlanReportBody,
  PlanReportResponse,
} from "@winning/shared/inquiry/plan-report.js";
export type {
  RecommendBody,
  RecommendResponse,
} from "@winning/shared/inquiry/recommend-topics.js";
export type {
  ReportsDetailResponse,
  ReportsListResponse,
} from "@winning/shared/inquiry/reports.js";
export type {
  SessionBody,
  SessionResponse,
} from "@winning/shared/inquiry/session.js";
export type {
  SubmissionBody,
  SubmissionResponse,
} from "@winning/shared/inquiry/submission.js";

/** 빈틈 후보(No.34, 35). source 는 어느 답변에서 나온 추정인지. */
export interface GapCandidate {
  id: string;
  text: string;
  /** 근거 문항 번호 1~7. */
  source: number;
}
