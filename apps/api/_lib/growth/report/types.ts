// 성장설계 리포트 생성(P4) 공유 계약. 순수 타입만 둔다. 모듈 간 드리프트를 막는 정본이다.
//
// 8단계(No.75): 1 활동 읽기 / 2 학년, 과목, 영역별 분류 / 3 반복 주제와 흐름 찾기 /
// 4 학생 조사 응답 대조 / 5 방향 일관성 계산 / 6 A~E 5축 진단 / 7 학년별 방향 설계 /
// 8 리포트 확정(서버는 조립과 저장만 한다. 단계 라벨은 시안 기준).
//
// 모델 호출 단계: 1, 3, 4, 5, 6, 7. 앱 계산 단계: 2, 8.
// 단계별 산출물이 저장되는 growth_reports 컬럼:
//   1 signals.byActivity / 2 signals.classification / 3 narrative_theme, grade_subthemes, stage,
//   sections(1-8) / 4 signals.match, sections(1-2, 1-6, 1-7, 1-11) / 5 consistency, sections(1-9, 1-10)
//   / 6 axis_scores, sections(2-1~2-10) / 7 sections(3-2~3-7, 3-11~3-13), step_state.planDraft
//   / 8 sections 전체 확정, status completed, growth_plan_items insert.

import type {
  PlanItemInsert,
  ProfileSurveyCopy,
} from "#api/_lib/growth/report/assemble.js";
import type { ResponseSchema } from "#api/_lib/growth/report/prompts.js";
import type {
  Axis,
  AxisEvaluation,
  ConsistencyOutcome,
  HighGrade,
  Narrative,
  PlanPeriod,
  PlanPriority,
  SectionItem,
  SemesterKey,
  Track,
  ValidationIssue,
} from "#api/_lib/growth/types.js";
import type { TenantDenyReason } from "#api/_lib/tenantUsage.js";

export type StepNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

// ---------------------------------------------------------------------------
// 입력 컨텍스트(회차 고정분 + 조회 결과). DB 행을 받아 context.ts 가 조립한다.
// ---------------------------------------------------------------------------

/** 분석 재료 활동 1건. activity_records 행에서 필요한 것만 평탄화한다. */
export interface ContextActivity {
  id: string;
  sourceProgram: "performance" | "deep" | "self" | "manual" | "upload";
  gradeLabel: HighGrade | null;
  semester: 1 | 2 | null;
  /** 교과 활동이면 과목군, 창체면 창체 접두 라벨, 없으면 null. */
  subjectGroup: string | null;
  subject: string | null;
  topic: string | null;
  /** 모델에 보여줄 본문. 주제, 개념, 결과, 한계, 소감 등을 한 덩어리 문자열로 합친 것. */
  text: string;
  /** 교과(curricular) / 창체(extracurricular) / 미분류. */
  group: "curricular" | "extracurricular" | "unclassified";
}

export interface ContextGradeSemester {
  key: SemesterKey;
  average: number | null;
  source: "direct" | "goal" | null;
}

export interface ContextUniversity {
  universityName: string;
  departmentName: string | null;
  /** 희망 학과와 입결 학과의 매칭 단계. approx 는 포함 매칭 후보가 하나뿐일 때의 근사다. */
  matchKind: "exact" | "approx" | "none";
  /** 매칭된 입결 학과명. none 이면 null. */
  matchedDepartmentName: string | null;
  /** admission_results 에서 찾은 최근 2개년 컷(일반, 추천형 전형의 grade_50, 없으면 grade_70). 없으면 빈 배열. */
  cuts: { year: number; grade: number | null }[];
}

export interface ReportContext {
  reportId: string;
  profileId: string;
  track: Track;
  /** 트랙에서 정한 현재 학년. 졸업, N수는 고3 취급. */
  currentGrade: HighGrade;
  /** 분석 범위 학기와 설명(tracks.analysisRange). */
  range: { semesters: SemesterKey[]; description: string };
  /** 트랙별 제외 항목(tracks.omittedSections). */
  omitted: { ids: string[]; reasons: string[] };
  /** 최종 리포트가 가져야 할 섹션 id 목록(sections.expectedSectionIds). */
  expectedSectionIds: string[];
  /** 1학년 자료 없음 플래그(고2 이상에서 1학년 활동 0건). */
  noFirstYearData: boolean;
  activities: ContextActivity[];
  /** 근거로 허용되는 id 목록 = activities 의 id. */
  evidenceIds: string[];
  /** 설문 답(문항 key 와 값). 없으면 빈 객체. */
  survey: Record<string, unknown>;
  profile: {
    schoolType: string | null;
    grade: HighGrade | null;
    semester: 1 | 2 | null;
    career: string | null;
    admissionYear: number | null;
  };
  grades: {
    system: "five" | "nine" | null;
    semesters: ContextGradeSemester[];
    note: string | null;
  };
  universities: ContextUniversity[];
  /** 이전 완료 회차의 서사(진로 변경 감지와 previous 표기용). 없으면 null. */
  previousNarrative: {
    theme: string;
    issuedAt: string;
    career: string | null;
  } | null;
  nowIso: string;
}

// ---------------------------------------------------------------------------
// 단계 산출물
// ---------------------------------------------------------------------------

/** 1단계: 활동별 신호. 모델이 축과 키워드를 달고, 연계 표현은 앱(linkagePhrases)이 단다. */
export interface ActivitySignal {
  activityId: string;
  axes: Axis[];
  /** 탐구 방식 한 단어(예: 자료 분석, 실험, 토론, 독서, 제작). */
  method: string | null;
  /** 반복 문제의식 후보 키워드. */
  keywords: string[];
  /** 앱이 단 연계 표현 신호(linkagePhrases.detectLinkage). */
  linkage: ("subject_link" | "grade_link")[];
  /** 한 줄 요약(모델). */
  summary: string;
}

/** 2단계: 앱 분류 결과. */
export interface Classification {
  byGrade: { grade: HighGrade; count: number }[];
  bySemester: { key: SemesterKey; count: number }[];
  bySubjectGroup: { subjectGroup: string; count: number }[];
  byGroup: {
    curricular: number;
    extracurricular: number;
    unclassified: number;
  };
  /** 분석 범위 밖이라 제외된 활동 id(범위 학기 밖). */
  outOfRangeIds: string[];
}

/** 4단계: 조사 응답 대조. 맞는 신호와 어긋나는 신호(No.57). */
export interface MatchSignals {
  aligned: { text: string; evidenceIds: string[] }[];
  conflicting: { text: string; evidenceIds: string[] }[];
}

/** 7단계 실행계획 초안 항목. growth_plan_items 컬럼과 1:1. */
export interface PlanItemDraft {
  program: "school" | "self" | "deep";
  title: string;
  description: string | null;
  priority: PlanPriority;
  axis: Axis | null;
  category: string | null;
  period: PlanPeriod;
  periodLabel: string | null;
  /** 마감일(YYYY-MM-DD). 과목 선택 시기 외에는 null. 학교 데이터가 없어 1차는 항상 null. */
  deadline: string | null;
}

/** 모델 단계 응답을 앱이 정규화한 결과. 단계마다 쓰는 필드만 채운다. */
export interface StepOutput {
  step: StepNumber;
  signals?: ActivitySignal[];
  classification?: Classification;
  narrative?: Narrative;
  match?: MatchSignals;
  consistency?: ConsistencyOutcome;
  axes?: AxisEvaluation[];
  /** 이 단계가 만든 섹션 항목(부분). 8단계에서 전체가 모인다. */
  sections?: SectionItem[];
  planDraft?: PlanItemDraft[];
}

// ---------------------------------------------------------------------------
// 단계 상태(growth_reports.step_state jsonb)
// ---------------------------------------------------------------------------

export type StepStatus = "pending" | "running" | "ok" | "failed";

export interface StepRecord {
  status: StepStatus;
  /** 모델 호출 횟수 누계(성공과 실패 합산, No.89). 앱 계산 단계는 요청 횟수. */
  attempts: number;
  startedAt: string | null;
  finishedAt: string | null;
  /** 마지막 실패의 검증 문제 목록. 성공하면 비운다. */
  issues: ValidationIssue[];
}

export interface StepState {
  steps: Partial<Record<StepNumber, StepRecord>>;
  /** 7단계 산출 실행계획 초안. 8단계가 읽어 growth_plan_items 로 옮긴다. */
  planDraft?: PlanItemDraft[];
  /** 종결 실패. 시도 상한 초과 등으로 회차를 더 진행할 수 없을 때. */
  terminal?: { reason: string; at: string; step: StepNumber };
}

/** 선점 RPC(fn_growth_claim_step) 반환. */
export type ClaimResult =
  | { kind: "claimed"; attempts: number }
  /** 이미 성공한 단계를 다시 요청. 저장분을 그대로 돌려준다(멱등). */
  | { kind: "done" }
  /** 회차가 draft/in_progress 가 아니거나 다른 사용자. */
  | { kind: "locked" }
  /** 앞 단계가 아직 ok 가 아니다. */
  | { kind: "order"; currentStep: number }
  /** 같은 단계가 지금 실행 중(선점 시각이 신선함). */
  | { kind: "running" }
  /** 시도 상한 초과. */
  | { kind: "exhausted"; attempts: number };

export type AdvanceOutcome =
  | { kind: "done"; state: StepState }
  | {
      kind: "ok";
      state: StepState;
      charged?: boolean;
      completion?: { issuedAt: string; planItemCount: number };
    }
  | {
      kind: "claim_error";
      claim: Exclude<ClaimResult, { kind: "claimed" } | { kind: "done" }>;
      state: StepState;
      terminal: boolean;
    }
  | {
      kind: "no_entitlement";
      reason: string;
      /** 스쿨멘토에서만 있다(catch_all, disabled, outside_period, grace, month_cap, term_cap). */
      tenantReason?: TenantDenyReason;
    }
  | { kind: "context_error" }
  | { kind: "superseded" }
  | { kind: "not_ready" }
  | {
      kind: "failure";
      failure: "validation" | "upstream" | "timeout" | "fatal";
      issues: ValidationIssue[];
      state: StepState;
      terminal: boolean;
      /** 직전 시도와 같은 검증 실패가 나와 남은 시도를 쓰지 않고 멈췄다. */
      repeated?: true;
    };

/** 이전 회차의 pending 항목. */
export interface CarriedItem {
  id: string;
  report_id: string;
  program: "school" | "self" | "deep";
  title: string;
  description: string | null;
  priority: PlanPriority;
  axis: Axis | null;
  category: string | null;
  period: PlanPeriod;
  period_label: string | null;
  deadline: string | null;
}

export interface Completion {
  sections: SectionItem[];
  planRows: PlanItemInsert[];
  profile: ProfileSurveyCopy;
}

export interface PromptBundle {
  system: string;
  user: string;
  responseSchema: ResponseSchema;
  maxOutputTokens: number;
  callInfo: CallInfo;
}

/**
 * 모델 호출 하나가 무엇인지 알리는 정보. 호출 기록(계기판)을 붙일 때 읽는다.
 * kind 는 1단계 묶음 batch, 4, 6, 7단계 섹션 section, match, planDraft, 나뉘지 않은 3, 5단계 step 이다.
 * sectionId 는 section 호출에서만, batchIndex(0부터)는 batch 호출에서만 값이 있다.
 * attempt 는 첫 호출 0, 같은 요청 안 재요청 1이다.
 */
export interface CallInfo {
  step: ModelStep;
  kind: "batch" | "section" | "match" | "planDraft" | "step";
  sectionId: string | null;
  batchIndex: number | null;
  attempt: 0 | 1;
}

export type ModelStep = 1 | 3 | 4 | 5 | 6 | 7;
