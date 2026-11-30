// 성장설계 API 응답과 요청 타입. 서버와 브라우저가 같이 쓰는 shared/growth 의 zod 계약에서 뽑는다.
// 계약이 바뀌면 shared/growth 를 고치고 이 파일은 손대지 않는다. 서버 쪽에 모양이 없는 큰 jsonb 필드
// (sections, signals 등)는 계약에서 unknown 으로 두어 화면 담당이 쓰는 시점에 좁힌다.
//
// 성공 본문에는 ok 필드가 없다. 실패는 apiResult.ts 의 ApiResult 로 돌려준다.

import type { z } from "zod";
import type {
  AggregateInput,
  activityViewSchema,
  collectBody,
  collectCommitResponseSchema,
  collectSummaryResponseSchema,
  collectSummarySchema,
  collectUploadSchema,
  currentSemesterSchema,
  extractResponseSchema,
  semesterSummarySchema,
  uploadUrlResponseSchema,
} from "../../../shared/growth/collect.js";
import type {
  highGradeSchema,
  semesterKeySchema,
  stepProgressSchema,
  trackSchema,
} from "../../../shared/growth/contract.js";
import type {
  planBodySchema,
  planGroupSchema,
  planItemViewSchema,
  planProgressSchema,
  planResponseSchema,
  programHandoffSchema,
} from "../../../shared/growth/plan.js";
import type {
  planItemBody,
  planItemResponseSchema,
} from "../../../shared/growth/plan-item.js";
import type {
  reportStepBody,
  stepResponseSchema,
} from "../../../shared/growth/report.js";
import type {
  childReportsListResponseSchema,
  lastTerminalSchema,
  openReportSummarySchema,
  reportDetailResponseSchema,
  reportListItemSchema,
  reportPlanItemSchema,
  reportsListResponseSchema,
} from "../../../shared/growth/reports.js";
import type {
  activityOverviewSchema,
  openReportSchema,
  profileInitialSchema,
  sourceCountsSchema,
  surveyAnswersSchema,
  surveyBootstrapResponseSchema,
  surveyEntitlementSchema,
  surveyPickSchema,
  surveyPostBody,
  surveyQuestionSchema,
  surveySaveResponseSchema,
  surveyValueSchema,
} from "../../../shared/growth/survey.js";

// ── 결과 ──────────────────────────────────────────────────────────────
export type ApiResult<T> =
  | { kind: "ok"; data: T }
  | {
      kind: "error";
      status: number;
      code: string;
      message: string;
      /** code, message, ok, error 를 뺀 나머지 본문 필드(attempts, issues, progress, terminal, open 등). */
      extra?: Record<string, unknown>;
    }
  | { kind: "timeout" };

// ── 공통 ──────────────────────────────────────────────────────────────
export type Track = z.output<typeof trackSchema>;
export type HighGrade = z.output<typeof highGradeSchema>;
export type SemesterKey = z.output<typeof semesterKeySchema>;
export type GradeSystem = "five" | "nine";

// ── 설문 ──────────────────────────────────────────────────────────────
export type SurveyQuestion = z.output<typeof surveyQuestionSchema>;
export type SurveyPick = z.output<typeof surveyPickSchema>;
export type SurveyValue = z.output<typeof surveyValueSchema>;
/** null 값은 해당 문항 비우기를 뜻한다. */
export type SurveyAnswers = z.output<typeof surveyAnswersSchema>;
export type SurveyEntitlement = z.output<typeof surveyEntitlementSchema>;
export type ProfileInitial = z.output<typeof profileInitialSchema>;
/** 미완(draft, in_progress) 회차 요약. 시작 화면, 사이드바, 학생 조사 복원이 함께 쓴다. */
export type OpenReport = z.output<typeof openReportSchema>;
export type SourceCounts = z.output<typeof sourceCountsSchema>;
/** 시작 화면용 활동 개요. */
export type ActivityOverview = z.output<typeof activityOverviewSchema>;
export type SurveyBootstrap = z.output<typeof surveyBootstrapResponseSchema>;
export type SaveSurveyRequest = z.input<typeof surveyPostBody>;
export type SaveSurveyResponse = z.output<typeof surveySaveResponseSchema>;

// ── 자료 수집(collect) ────────────────────────────────────────────────
export type CurrentSemester = z.output<typeof currentSemesterSchema>;
/** summary 와 commit 이 공유하는 집계 입력. */
export type CollectAggregateRequest = Omit<
  Extract<z.input<typeof collectBody>, { action: "summary" }>,
  "action"
>;
export type UploadRequest = Omit<
  Extract<z.input<typeof collectBody>, { action: "upload-url" }>,
  "action"
>;
export type SemesterRow = z.output<typeof semesterSummarySchema>;
export type CollectUpload = z.output<typeof collectUploadSchema>;
export type GradeInputSemester = z.output<
  typeof collectSummarySchema
>["gradeInputs"]["semesters"][number];
export type CollectSummary = z.output<typeof collectSummarySchema>;
/** 활동 선택 화면용 활동 행(planned 제외). */
export type ActivityView = z.output<typeof activityViewSchema>;
export type CollectSummaryResponse = z.output<
  typeof collectSummaryResponseSchema
>;
export type CollectCommitResponse = z.output<
  typeof collectCommitResponseSchema
>;
export type UploadUrlResult = z.output<typeof uploadUrlResponseSchema>;
export type ExtractResult = z.output<typeof extractResponseSchema>;
export type { AggregateInput };

// ── 리포트 생성(report) ───────────────────────────────────────────────
export type StepProgress = z.output<typeof stepProgressSchema>;
/** 화면은 단계 번호를 number 로 다룬다. 1~8 검사는 서버 계약(reportStepBody)이 한다. */
export type ReportStepRequest = Omit<z.input<typeof reportStepBody>, "step"> & {
  step: number;
};
export type ReportStepResponse = z.output<typeof stepResponseSchema>;

// ── 저장 리포트(reports) ──────────────────────────────────────────────
export type ReportListItem = z.output<typeof reportListItemSchema>;
export type OpenReportSummary = z.output<typeof openReportSummarySchema>;
export type LastTerminal = z.output<typeof lastTerminalSchema>;
export type ReportsList = z.output<typeof reportsListResponseSchema>;
/** 학부모가 자녀의 완료 회차를 볼 때의 목록 응답. child.name 은 이름이 없으면 null. */
export type ChildReportsList = z.output<typeof childReportsListResponseSchema>;
export type ReportDetailView = "parent";
export type ReportPlanItem = z.output<typeof reportPlanItemSchema>;
export type ReportDetail = z.output<typeof reportDetailResponseSchema>;

// ── 실행계획(plan) ────────────────────────────────────────────────────
export type PlanItemView = z.output<typeof planItemViewSchema>;
export type PlanProgram = PlanItemView["program"];
export type PlanGroup = z.output<typeof planGroupSchema>;
export type PlanProgress = z.output<typeof planProgressSchema>;
export type ProgramHandoff = z.output<typeof programHandoffSchema>;
export type PlanBody = z.output<typeof planBodySchema>;
export type PlanResponse = z.output<typeof planResponseSchema>;
export type PlanItemAction = z.input<typeof planItemBody>;
export type PlanItemChangeResponse = z.output<typeof planItemResponseSchema>;
