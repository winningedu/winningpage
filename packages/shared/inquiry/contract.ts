// 심화탐구 계약의 공통 층. 서버(apps/api/_lib/inquiry, apps/api/_routes/inquiry)와 브라우저(apps/web/src/lib/inquiry)가 함께 쓰는 열거값, 도메인 problem code, 뷰 스키마.
// 요청, 응답 스키마는 라우트 파일(session.ts, assets.ts 등)에 둔다. 명세 v7.1 번호를 주석에 적는다(docs/deep-inquiry-dev-plan.md 와 같은 번호).

import { z } from "zod";
import { HIGH_GRADES } from "#shared/common/grades.js";

export type SessionStatus = z.output<typeof sessionStatusSchema>;
export type ScreenStep = z.output<typeof screenStepSchema>;
export type GradeLabel = z.output<typeof gradeLabelSchema>;
export type Semester = z.output<typeof semesterSchema>;
export type Area = z.output<typeof areaSchema>;
export type Stage = z.output<typeof stageSchema>;
export type LinkKind = z.output<typeof linkKindSchema>;
export type LinkageType = z.output<typeof linkageTypeSchema>;
export type Fit = z.output<typeof fitSchema>;
export type Reliability = z.output<typeof reliabilitySchema>;
export type AssetKind = z.output<typeof assetKindSchema>;
export type GenerationMode = z.output<typeof generationModeSchema>;
export type SectionId = z.output<typeof sectionIdSchema>;
export type SectionGroup = z.output<typeof sectionGroupSchema>;
export type RubricItemId = z.output<typeof rubricItemIdSchema>;
export type Level = z.output<typeof levelSchema>;
export type CoreErrorId = z.output<typeof coreErrorIdSchema>;
export type SubmissionLabel = z.output<typeof submissionLabelSchema>;
export type SourceStatus = z.output<typeof sourceStatusSchema>;
export type InterviewTaskType = z.output<typeof interviewTaskTypeSchema>;
export type InterviewSourceType = z.output<typeof interviewSourceTypeSchema>;
export type InterviewEnding = z.output<typeof interviewEndingSchema>;
export type InterviewAnswers = z.output<typeof interviewAnswersSchema>;
export type AssetInput = z.output<typeof assetInputSchema>;
export type RecordCandidate = z.output<typeof recordCandidateSchema>;
export type SubmissionSections = z.output<typeof submissionSectionsSchema>;
export type TopicDetail = z.output<typeof topicDetailSchema>;
export type SectionPlan = z.output<typeof sectionPlanSchema>;
export type SourceTableRow = z.output<typeof sourceTableRowSchema>;
export type SearchPlanRow = z.output<typeof searchPlanRowSchema>;
export type DesignReport = z.output<typeof designReportSchema>;
export type RubricItemResult = z.output<typeof rubricItemResultSchema>;
export type CoreErrorResult = z.output<typeof coreErrorResultSchema>;
export type FixItem = z.output<typeof fixItemSchema>;
export type SourceCheck = z.output<typeof sourceCheckSchema>;
export type EvaluationReport = z.output<typeof evaluationReportSchema>;
export type ActivityFields = z.output<typeof activityFieldsSchema>;
export type GrowthHandoff = z.output<typeof growthHandoffSchema>;
export type HandoffView = z.output<typeof handoffViewSchema>;
export type ModeState = z.output<typeof modeStateSchema>;
export type GenerationState = z.output<typeof generationStateSchema>;
export type SessionView = z.output<typeof sessionViewSchema>;
export type AssetView = z.output<typeof assetViewSchema>;
export type TopicView = z.output<typeof topicViewSchema>;
export type QuotaView = z.output<typeof quotaViewSchema>;
export type DesignView = z.output<typeof designViewSchema>;
export type SubmissionView = z.output<typeof submissionViewSchema>;
export type EvaluationView = z.output<typeof evaluationViewSchema>;
export type FinalizePreview = z.output<typeof finalizePreviewSchema>;
export type SessionInfo = z.output<typeof sessionInfoSchema>;
export type ValidationIssue = z.output<typeof validationIssueSchema>;
export type GenerationFailureExtra = z.output<
  typeof generationFailureExtraSchema
>;

/** 심화탐구 라우트의 도메인 problem code. 공통 코드(UNAUTHENTICATED, METHOD_NOT_ALLOWED 등)는 packages/shared/http/codes.ts 다. */
export const INQUIRY_ERROR = {
  INVALID_BODY: "INVALID_BODY",
  INVALID_QUERY: "INVALID_QUERY",
  NO_ENTITLEMENT: "NO_ENTITLEMENT",
  QUOTA_EXHAUSTED: "QUOTA_EXHAUSTED",
  SESSION_NOT_FOUND: "SESSION_NOT_FOUND",
  SESSION_NOT_OPEN: "SESSION_NOT_OPEN",
  SESSION_LOCKED: "SESSION_LOCKED",
  STEP_ORDER: "STEP_ORDER",
  RECORD_NOT_FOUND: "RECORD_NOT_FOUND",
  PLAN_ITEM_NOT_FOUND: "PLAN_ITEM_NOT_FOUND",
} as const;

/** 세션 상태(No.23). API 응답 status 와 다른 값이다. */
export const sessionStatusSchema = z.enum([
  "draft",
  "in_progress",
  "completed",
  "archived",
]);
/** 화면 단계 1~6(정보 입력, 주제 추천, 설계 리포트, 보고서 작성, 평가 리포트, 확정과 저장). */
export const screenStepSchema = z.literal([1, 2, 3, 4, 5, 6]);
/** 고등학교 학년(No.27). */
export const gradeLabelSchema = z.enum(HIGH_GRADES);
export const semesterSchema = z.literal([1, 2]);
/** 제출 영역. subject 는 교과, 나머지는 창의적 체험활동 영역. 자기평가와 같은 네 값을 이 도메인이 따로 가진다. */
export const areaSchema = z.enum(["subject", "autonomy", "club", "career"]);
/** 제출 영역 네 값(화면 순서). */
export const AREAS = areaSchema.options;

export const AREA_LABELS: Record<Area, string> = {
  subject: "교과",
  autonomy: "자율",
  club: "동아리",
  career: "진로",
};

/** 학년 단계(No.44). 씨앗, 개화, 만개. growth_reports.stage 와 같은 값. */
export const stageSchema = z.enum(["seed", "flower", "bloom"]);
/** 연계 유형 4종(No.5). 후속, 전이, 비판, 확장. */
export const linkKindSchema = z.enum([
  "followup",
  "transfer",
  "critique",
  "extension",
]);
/** 연계 허용값(No.123). 간접(indirect)은 이번 범위에 없다. */
export const linkageTypeSchema = z.enum([
  "direct",
  "interest_based_provisional",
]);
/** 학년 단계 적합도(No.110). 맞음, 보통, 어긋남. */
export const fitSchema = z.enum(["match", "neutral", "off"]);
/** 자산 신뢰도(No.38). A 원문 확보, B 회상 복원, C 주제만. */
export const reliabilitySchema = z.enum(["A", "B", "C"]);
/** 자산 확보 경로(No.31). */
export const assetKindSchema = z.enum(["record", "interview", "oneline"]);
/** 생성 모드(No.122). */
export const generationModeSchema = z.enum([
  "topic_recommendation",
  "design_report",
  "evaluation_report",
]);
/** 보고서 8절 식별자(No.6). */
export const sectionIdSchema = z.enum([
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
]);
export const sectionGroupSchema = z.enum(["intro", "body", "conclusion"]);
/** 루브릭 6항목(No.82). */
export const rubricItemIdSchema = z.enum([
  "linkage",
  "question",
  "method",
  "evidence",
  "conclusion",
  "structure",
]);
/** 수준 0~4(No.83). */
export const levelSchema = z.literal([0, 1, 2, 3, 4]);
/** 핵심 오류 6종(No.85). */
export const coreErrorIdSchema = z.enum([
  "variable_mismatch",
  "proxy_undeclared",
  "correlation_as_cause",
  "overclaim",
  "unsourced_number",
  "placeholder_left",
]);
/** 제출 상태 라벨 4종(No.92). */
export const submissionLabelSchema = z.enum([
  "ready_with_minor_edits",
  "revision_needed",
  "major_revision_needed",
  "not_evaluable",
]);
/** 출처 상태 3종(No.96). 확인 완료는 조회 기록이 있을 때만 쓸 수 있다(1차 미도달). */
export const sourceStatusSchema = z.enum([
  "retrieved_verified",
  "supplied_unverified",
  "search_target",
]);
/** 회상 인터뷰 2번 과제 유형(No.33). */
export const interviewTaskTypeSchema = z.enum([
  "survey",
  "experiment",
  "analysis",
  "review",
  "presentation",
  "making",
]);
/** 회상 인터뷰 3번 자료 출처(No.33, 다중 선택). */
export const interviewSourceTypeSchema = z.enum([
  "textbook",
  "internet",
  "paper",
  "measurement",
  "statistics",
]);
/** 회상 인터뷰 5번 마무리 방식(No.33). */
export const interviewEndingSchema = z.enum(["summary", "claim"]);

/** 회상 인터뷰 답(No.33). q1 은 필수, 나머지는 선택. */
export const interviewAnswersSchema = z.object({
  q1: z.string(),
  q2: interviewTaskTypeSchema.nullish(),
  q3: z.array(interviewSourceTypeSchema).optional(),
  q4: z.string().nullish(),
  q5: interviewEndingSchema.nullish(),
  q6: z.string().nullish(),
  q7: z.string().nullish(),
});

/** 세션 자산(No.40). position 0 이 기본 출발 활동. */
export const assetInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("record"), activityRecordId: z.string() }),
  z.object({
    kind: z.literal("interview"),
    answers: interviewAnswersSchema,
    gaps: z.array(z.string()),
  }),
  z.object({ kind: z.literal("oneline"), text: z.string() }),
]);

/** 출발 활동 후보 한 건(activity_records 요약, No.36). */
export const recordCandidateSchema = z.object({
  id: z.string(),
  sourceProgram: z.string(),
  status: z.string(),
  gradeLabel: z.string().nullable(),
  semester: z.number().nullable(),
  subjectGroup: z.string().nullable(),
  subject: z.string().nullable(),
  topic: z.string().nullable(),
  concept: z.string().nullable(),
  limitation: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  createdAt: z.string(),
});

/** 8절 작성본(No.129). 키는 SectionId. */
export const submissionSectionsSchema = z.record(sectionIdSchema, z.string());
const sectionCountsSchema = z.record(sectionIdSchema, z.number());
const placeholderCountsSchema = z.partialRecord(sectionIdSchema, z.number());

/** 주제 12항목(No.49)과 서버 고정값. */
export const topicDetailSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  question: z.string(),
  hypothesis1: z.string(),
  hypothesis2: z.string(),
  verifiability: z.string(),
  concepts: z.array(z.string()),
  methodSteps: z.array(z.string()),
  sourceCandidates: z.array(z.string()),
  reason: z.string(),
  careerLink: z.string(),
  nextDirection: z.string(),
  /** 경로 도식(No.50): 출발 활동, 연계 유형, 이번 탐구 질문. */
  path: z.object({ from: z.string(), via: z.string(), to: z.string() }),
  /** 비권장 유형일 때 어긋나는 이유(No.110, 154). */
  fitReason: z.string().nullable(),
  /** 예비 주제일 때 이전 활동 확인 질문 3개(No.146). */
  followUpQuestions: z.array(z.string()),
});

/** 설계 리포트 절별 설계(No.60). */
export const sectionPlanSchema = z.object({
  id: sectionIdSchema,
  role: z.string(),
  must: z.array(z.string()),
  avoid: z.array(z.string()),
  tip: z.string(),
});

/** 자료 출처표 한 행(No.10). 1차는 source, asOf 가 항상 "확인 필요". */
export const sourceTableRowSchema = z.object({
  item: z.string(),
  source: z.string(),
  asOf: z.string(),
});

/** 검색 계획 한 행(No.64). */
export const searchPlanRowSchema = z.object({
  keyword: z.string(),
  institution: z.string(),
  item: z.string(),
});

/** 설계 리포트 본문(No.57~70). 상수 부분(루브릭, 체크리스트, 금지)은 저장하지 않고 조회 때 붙인다. */
export const designReportSchema = z.object({
  verifiability: z.string(),
  sections: z.array(sectionPlanSchema),
  sourceTable: z.array(sourceTableRowSchema),
  searchPlan: z.array(searchPlanRowSchema),
  interpretQuestions: z.object({
    same: z.string(),
    different: z.string(),
    insufficient: z.string(),
  }),
  scope: z.object({
    minimum: z.array(z.string()),
    optional: z.array(z.string()),
  }),
});

/** 평가 항목 하나의 판정(No.83, 94). */
export const rubricItemResultSchema = z.object({
  id: rubricItemIdSchema,
  level: levelSchema,
  score: z.number(),
  met: z.array(z.string()),
  unmet: z.array(z.string()),
  evidence: z.string(),
  /** 핵심 오류로 상한이 걸렸을 때의 사유. */
  capReason: z.string().nullable(),
});

export const coreErrorResultSchema = z.object({
  id: coreErrorIdSchema,
  location: sectionIdSchema,
  detail: z.string(),
  /** 어느 항목의 수준을 몇으로 제한했는지. */
  effect: z.string(),
});

/** 먼저 고칠 것 한 건(No.95). */
export const fixItemSchema = z.object({
  location: sectionIdSchema,
  problem: z.string(),
  impact: z.string(),
  action: z.string(),
  check: z.string(),
});

export const sourceCheckSchema = z.object({
  text: z.string(),
  status: sourceStatusSchema,
});

/** 평가 리포트 본문(No.81~102). */
export const evaluationReportSchema = z.object({
  total: z.number(),
  label: submissionLabelSchema,
  items: z.array(rubricItemResultSchema),
  coreErrors: z.array(coreErrorResultSchema),
  fixFirst: z.array(fixItemSchema),
  mustFix: z.array(fixItemSchema),
  /** 체크리스트 13 충족 여부(No.66). */
  checklist: z.array(z.object({ id: z.string(), met: z.boolean() })),
  sources: z.array(sourceCheckSchema),
  /** 절별 대괄호 자리표시자 개수(No.78). */
  placeholders: placeholderCountsSchema,
});

/** 확정 저장 7항목(No.104). */
export const activityFieldsSchema = z.object({
  topic: z.string(),
  concept: z.string(),
  method: z.string(),
  result: z.string(),
  limitation: z.string(),
  numbers: z.array(z.string()),
  sources: z.array(z.string()),
});

/** 성장설계 수신 8종(No.107). */
export const growthHandoffSchema = z.object({
  reportId: z.string(),
  issuedAt: z.string(),
  theme: z.string().nullable(),
  subthemes: z.array(
    z.object({ grade: gradeLabelSchema, stage: stageSchema, text: z.string() }),
  ),
  stage: stageSchema.nullable(),
  weakAxes: z.array(z.string()),
  signals: z.unknown(),
  planItems: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string().nullable(),
      category: z.string().nullable(),
      axis: z.string().nullable(),
    }),
  ),
  /** 발행일이 오래됨(No.107, 181). */
  stale: z.boolean(),
  /** 세션 학년 단계와 리포트 단계가 다름(No.109, 178). */
  stageMismatch: z.boolean(),
});

export const handoffViewSchema = growthHandoffSchema.extend({
  autoSelectedPlanItemId: z.string().nullable(),
});

/** 생성 mode 하나의 진행 상태. */
export const modeStateSchema = z.object({
  status: z.enum(["pending", "running", "ok", "failed"]),
  attempts: z.number(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  issues: z.array(z.unknown()),
});

/** 세션 생성 상태. */
export const generationStateSchema = z.object({
  modes: z.record(generationModeSchema, modeStateSchema),
  terminal: z
    .object({ reason: z.string(), at: z.string(), mode: z.string() })
    .nullable(),
});

export const sessionViewSchema = z.object({
  id: z.string(),
  status: sessionStatusSchema,
  /** 화면 단계 1~6. */
  currentStep: screenStepSchema,
  gradeLabel: gradeLabelSchema.nullable(),
  semester: semesterSchema.nullable(),
  career: z.string().nullable(),
  area: areaSchema,
  /** 교과일 때만 값이 있다. */
  subject: z.string().nullable(),
  /** 교과가 아닐 때만 값이 있고 비어 있을 수 있다. */
  activityName: z.string().nullable(),
  growthReportId: z.string().nullable(),
  planItemId: z.string().nullable(),
  replyPending: z.boolean(),
  selectedTopicId: z.string().nullable(),
  designReportId: z.string().nullable(),
  latestEvaluationId: z.string().nullable(),
  finalReportId: z.string().nullable(),
  topicRoundCount: z.number(),
  evaluationCount: z.number(),
  generation: generationStateSchema,
  lastActivityAt: z.string(),
  completedAt: z.string().nullable(),
});

export const assetViewSchema = z.object({
  id: z.string(),
  kind: assetKindSchema,
  reliability: reliabilitySchema,
  position: z.number(),
  activityRecordId: z.string().nullable(),
  interviewAnswers: interviewAnswersSchema.nullable(),
  gaps: z.array(z.string()),
  onelineText: z.string().nullable(),
  /** 기록은 topic, 인터뷰는 q1, 한 줄은 text. 없으면 null. */
  summary: z.string().nullable(),
});

export const topicViewSchema = z.object({
  id: z.string(),
  round: z.number(),
  idx: z.literal([1, 2, 3]),
  linkKind: linkKindSchema,
  linkageType: linkageTypeSchema,
  fit: fitSchema,
  selected: z.boolean(),
  detail: topicDetailSchema,
});

/** serviceAccess readQuotaSnapshot 그대로. null 은 정보 없음(0 이 아니다). */
export const quotaViewSchema = z.object({
  quotaTotal: z.number().nullable(),
  quotaUsed: z.number().nullable(),
  quotaRemaining: z.number().nullable(),
  planEndsAt: z.string().nullable(),
  planLabel: z.string().nullable(),
});

export const designViewSchema = designReportSchema.extend({
  overview: z.object({
    topicTitle: z.string(),
    subtitle: z.string(),
    linkKindLabel: z.string(),
    startActivity: z.string(),
    startGap: z.string().nullable(),
    question: z.string(),
    hypothesis1: z.string(),
    hypothesis2: z.string(),
    fit: fitSchema,
    fitLabel: z.string(),
    fitReason: z.string().nullable(),
    stageLabel: z.string(),
    planItemTitle: z.string().nullable(),
  }),
  reliability: reliabilitySchema,
  reliabilityNotice: z.string().nullable(),
  /** SECTIONS 상수(서버가 조회 때 붙인다). */
  lengths: z.array(
    z.object({
      id: sectionIdSchema,
      numeral: z.string(),
      title: z.string(),
      group: sectionGroupSchema,
      recommendedChars: z.number().nullable(),
      hint: z.string(),
      example: z.string(),
    }),
  ),
  /** CHECKLIST 상수. */
  checklist: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      rubric: rubricItemIdSchema.nullable(),
      section: sectionIdSchema,
      guidanceOnly: z.boolean(),
    }),
  ),
  rubricPreview: z.array(
    z.object({
      id: rubricItemIdSchema,
      label: z.string(),
      maxScore: z.number(),
    }),
  ),
  /** DESIGN_FORBIDDEN 상수. */
  forbidden: z.array(z.string()),
});

export const submissionViewSchema = z.object({
  id: z.string(),
  revision: z.number(),
  sections: submissionSectionsSchema,
  /** 저장된 원문 기준 글자 수(화면 카운터). */
  counts: sectionCountsSchema,
  /** 자리표시자를 뺀 글자 수. sections 로 다시 센다. */
  strippedCounts: sectionCountsSchema,
  placeholders: placeholderCountsSchema,
  isDraft: z.boolean(),
  updatedAt: z.string(),
});

export const evaluationViewSchema = evaluationReportSchema.extend({
  id: z.string(),
  /** 평가한 작성본의 revision. */
  revision: z.number(),
  createdAt: z.string(),
});

export const finalizePreviewSchema = z.object({
  summary: z.object({
    topic: z.string(),
    area: areaSchema,
    subject: z.string().nullable(),
    activityName: z.string().nullable(),
    /** 출발 활동 요약과 연계 유형 라벨. */
    linkage: z.string(),
    concepts: z.array(z.string()),
    limitation: z.string(),
    score: z.number(),
    label: submissionLabelSchema,
    planItemTitle: z.string().nullable(),
  }),
  fields: activityFieldsSchema,
  missing: z.array(z.string()),
});

/** 세션 정보 입력(화면 1). */
export const sessionInfoSchema = z.object({
  gradeLabel: gradeLabelSchema,
  semester: semesterSchema,
  career: z.string(),
  area: areaSchema,
  /** 교과일 때만 값이 있다. */
  subject: z.string().nullable(),
  /** 교과가 아닐 때만 값이 있고 비워도 된다. */
  activityName: z.string().nullable(),
});

/** 모델 응답 검증 이슈. */
export const validationIssueSchema = z.object({
  code: z.string(),
  message: z.string(),
  path: z.string().optional(),
});

/** 생성 실패 problem 의 확장 멤버(모델 실패류). */
export const generationFailureExtraSchema = z.object({
  attempts: z.number().optional(),
  issues: z.array(validationIssueSchema).optional(),
  terminal: z.boolean().optional(),
  generation: generationStateSchema.optional(),
});
