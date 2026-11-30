// 자기평가서(selfeval) 공유 계약. 순수 타입과 상수만 둔다. 엔진, API, UI 가 같은 모양을 쓰도록
// 여기가 정본이다. jsonb 컬럼(selfeval_sessions.growth_snapshot, step_state, reply_pending,
// selfeval_session_activities.analysis, fit_reasons, selfeval_reports.sections, score,
// mandatory_fixes, char_count)의 키는 전부 이 파일의 타입과 같다.
//
// 단계(명세 No.83 current_step): 0 생성됨 / 1 기본 입력 저장 / 2 활동 선택 확정 / 3 분석 완료 /
// 4 생성 성공 / 5 검증 완료 / 6 최종 저장. 모델 호출 단계는 analyze, write, verify 셋이다.

import type { z } from "zod";
import type { HIGH_GRADES } from "../../../shared/selfeval/contract.js";
import type {
  charCountSchema,
  evidenceSchema,
  generationSectionsSchema,
  mandatoryFixSchema,
  paragraphSchema,
  sentenceSchema,
  verificationSectionsSchema,
} from "../../../shared/selfeval/sections.js";
import type {
  ReportPayload,
  ReportTagMap,
  ReportViewStatus,
} from "../../../src/lib/selfeval/reportTypes.js";
import type { callStructured } from "../ai/gemini.js";
import type { TenantDenyReason } from "../tenantUsage.js";
import type { ANALYSIS_FIELDS, LINK_TYPES } from "./constants.js";
import type { StepFailureKind } from "./runModelStep.js";

// ---------------------------------------------------------------------------
// 모델이 제안한 근거를 서버가 거른다(명세 No.145, 48, 199, 80, 200, 5, 161)
// ---------------------------------------------------------------------------

/** 학생이 확인했고 포함으로 둔 수기 메모(명세 No.161). */
export interface MemoEvidenceSource {
  id: string;
  text: string;
  /** 소속 기록 id. 정하지 못했으면 null(명세 No.188). */
  belongsTo: string | null;
}

// ---------------------------------------------------------------------------
// 모델이 제안한 근거를 서버가 거른다(명세 No.145, 48, 199, 80, 200, 5, 161)
// ---------------------------------------------------------------------------

/** 이번 세션에서 근거가 될 수 있는 기록 하나. P, D, A 구분은 sourceTypeOfRecord 가 정한다. */
export interface RecordEvidenceSource {
  id: string;
  sourceType: "P" | "D" | "A";
  /** record_status 가 completed 인 기록만 근거가 된다(명세 No.200). */
  completed: boolean;
  /** 값이 있는 항목의 글. 비운 항목은 넣지 않는다. */
  itemTexts: Partial<Record<AnalysisField, string>>;
}

export type ValidationIssue = StepIssue;

/** 모델을 부르지 않는 단계 조작(분석 저장, 편집 저장 등)의 결과. */
export type SimpleOutcome<T> =
  | { kind: "done"; result: T }
  | Extract<Outcome<never>, { kind: "order" | "rejected" }>;

export interface StepSpec<T> {
  /** 재요청 메모를 받아 프롬프트를 만든다. 첫 시도는 빈 배열이다. */
  build(retryNotes: string[]): PromptBundle;
  /** soft 사유만 있는 성공은 softIssues 로 알려 첫 시도에만 재요청하게 한다. */
  validate(value: unknown):
    | {
        ok: true;
        patch: Record<string, unknown>;
        result: T;
        softIssues?: ValidationIssue[];
      }
    | { ok: false; issues: ValidationIssue[] };
  /** validate 의 patch 에 덧붙이는 patch(예: regenerate_increment). */
  patchOnSuccess?: Record<string, unknown>;
  /** true 면 시도 상한에 닿아도 세션을 종결하지 않는다(연계 판정, 명세 No.196). */
  keepSession?: boolean;
  /**
   * 단계를 ok 로 닫기 전에 결과를 저장한다(연계 저장 등). 던지면 단계는 실패로 닫혀 다시 시도할 수 있다.
   * 돌려준 값이 단계 결과가 된다.
   */
  beforeClose?(result: T): Promise<T>;
}

export interface ModelStepDeps {
  callStructured: typeof callStructured;
  now: () => string;
  /** 이 요청이 시작된 시각(Date.now). 단계 예산 계산에 쓴다. */
  startedAt: number;
}

export type Outcome<T> =
  | {
      kind: "ok";
      result: T;
      /** 이 단계의 모델 호출 누계(선점 때까지의 시도 포함). */
      attempts: number;
      softIssues: ValidationIssue[];
    }
  | { kind: "locked" }
  | { kind: "running" }
  | { kind: "order"; currentStep: number }
  | { kind: "superseded" }
  | { kind: "exhausted"; terminal: boolean }
  | {
      kind: "failure";
      failure: StepFailureKind;
      issues: ValidationIssue[];
      attempts: number;
      /** 시도 상한 때문에 세션이 종결(archived)됐는가. */
      terminal: boolean;
      /** 이 실패 때문에 차감을 되돌렸는가(검증 단계만 쓴다). */
      reversed?: boolean;
    }
  | { kind: "no_entitlement"; tenantReason?: TenantDenyReason }
  | { kind: "quota_exhausted"; tenantReason?: TenantDenyReason }
  | { kind: "regenerate_exhausted" }
  | {
      kind: "rejected";
      status: number;
      code: string;
      message: string;
      extra?: Record<string, unknown>;
    };

export interface StudentProfileRow {
  grade: string | null;
  semester: number | null;
  career: string | null;
  department: string | null;
  universities: string[];
}

export interface ReportRow {
  id: string;
  session_id: string;
  report_type: ReportType;
  revision: number;
  sections: unknown;
  char_count: unknown;
  score: number | null;
  mandatory_fixes: unknown;
  created_at: string;
}

export interface SessionActivityRow {
  activity_record_id: string;
  role: "core" | "support";
  fit_score: number | null;
  fit_reasons: unknown;
  analysis: unknown;
  analysis_source: "model" | "student" | null;
}

/** 목록용. 큰 jsonb(growth_snapshot, career, school_prompt 등)를 읽지 않는다. */
export type SessionListRow = Pick<
  SessionRow,
  | "id"
  | "status"
  | "current_step"
  | "academic_year"
  | "semester"
  | "area"
  | "subject"
  | "activity_name"
  | "step_state"
  | "last_activity_at"
  | "completed_at"
>;

export interface SessionRow {
  id: string;
  profile_id: string;
  status: "draft" | "in_progress" | "completed" | "archived";
  current_step: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  academic_year: number | null;
  grade_label: "고1" | "고2" | "고3" | null;
  semester: 1 | 2 | null;
  area: "subject" | "autonomy" | "club" | "career" | null;
  subject: string | null;
  activity_name: string | null;
  school_prompt: string | null;
  teacher_note: string | null;
  target_chars: number | null;
  target_chars_mode: "with_space" | "without_space";
  career: CareerInfo | Record<string, never>;
  growth_report_id: string | null;
  growth_applied: boolean;
  growth_snapshot: GrowthSnapshot | null;
  plan_item_id: string | null;
  reply_pending: ReplyPending | null;
  regenerate_count: number;
  step_state: unknown;
  ledger_id: string | null;
  ledger_reversed_at: string | null;
  last_activity_at: string;
  completed_at: string | null;
  created_at: string;
}

export interface StoredReport {
  sessionId: string;
  finalRevision: number;
  /** 만들지 못한 리포트(failed)는 null. */
  payload: ReportPayload | null;
  tagMap: ReportTagMap;
  status: ReportViewStatus;
  attempts: number;
  builtAt: string;
}

export interface PromptBundle {
  system: string;
  user: string;
  responseSchema: Record<string, unknown>;
  maxOutputTokens: number;
}

export interface SupportLinkState {
  id: string;
  /** link 는 연계 문장을 쓰고, contribute 는 기여 항목으로만 쓴다. */
  mode: "link" | "contribute";
  reason: "linked" | "implicit_unconfirmed" | "no_link";
  hop: number | null;
  typeLabel: string | null;
  strength: LinkStrength | null;
  confirmed: boolean;
  /** 연계 선에 적힌 양쪽 인용. */
  quotes: string[];
  /** 앞 기록에서 뽑은 구체물 낱말. contribute 면 빈 배열. */
  carried: string[];
}

export interface EvidenceSources {
  records: RecordEvidenceSource[];
  memos: MemoEvidenceSource[];
}

/** 고등학교 학년 라벨. 값은 shared/selfeval/contract.ts 의 HIGH_GRADES 다. */
export type HighGrade = (typeof HIGH_GRADES)[number];

/** 성장설계 역량 축. */
export type Axis = "A" | "B" | "C" | "D" | "E";

// ---------------------------------------------------------------------------
// 세션
// ---------------------------------------------------------------------------

export type SessionStatus = "draft" | "in_progress" | "completed" | "archived";

export type SessionStep = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** 작성 영역(명세 No.20). subject 는 교과, 나머지는 창의적 체험활동 영역. */
export type Area = "subject" | "autonomy" | "club" | "career";

export type TargetCharsMode = "with_space" | "without_space";

export type ModelStepKey = "link" | "analyze" | "write" | "verify";

export type StepStatus = "pending" | "running" | "ok" | "failed";

export interface StepIssue {
  code: string;
  message: string;
  path?: string;
}

export interface StepRecord {
  status: StepStatus;
  attempts: number;
  startedAt: string | null;
  finishedAt: string | null;
  issues: StepIssue[];
}

export type StepTerminal = {
  reason: string;
  at: string;
  step: ModelStepKey | null;
};

export interface StepState {
  steps: Partial<Record<ModelStepKey, StepRecord>>;
  terminal?: StepTerminal;
}

/** 진로 정보(명세 No.25). student_profiles 의 career, department, universities 와 같은 뜻. */
export type CareerInfo = {
  career: string | null;
  department: string | null;
  universities: string[];
};

/** 성장설계 회신 실패 기록(명세 No.75). 다음 진입 때 서버가 다시 보낸다. */
export type ReplyPending = {
  itemId: string;
  refId: string;
  failedAt: string;
  lastError: string;
};

// ---------------------------------------------------------------------------
// 성장설계 수신 8종(명세 No.68). 세션 생성 때 growth_snapshot 에 고정한다.
// ---------------------------------------------------------------------------

export type GrowthStage = "seed" | "flower" | "bloom";

export type GrowthWeakAxis = {
  axis: Axis;
  name: string;
  count: number;
  required: number;
  guideline: string;
};

export type GrowthPlanItemRef = {
  id: string;
  title: string;
  description: string | null;
  axis: Axis | null;
  category: string | null;
};

export type GrowthSnapshot = {
  reportId: string;
  issuedAt: string;
  narrativeTheme: string | null;
  gradeSubthemes: { grade: HighGrade; stage: GrowthStage; text: string }[];
  stage: GrowthStage | null;
  weakAxes: GrowthWeakAxis[];
  alignedSignals: string[];
  conflictingSignals: string[];
  planItems: GrowthPlanItemRef[];
};

// ---------------------------------------------------------------------------
// 활동 기록과 선택(명세 No.26~36, No.84)
// ---------------------------------------------------------------------------

export type ActivityRole = "core" | "support";

/** activity_records 행에서 엔진이 읽는 모양. DB 컬럼명을 camelCase 로 옮긴 것. */
export type ActivityRecordLike = {
  id: string;
  sourceProgram: "performance" | "deep" | "self" | "manual" | "upload";
  status: "planned" | "draft" | "confirmed" | "final";
  gradeLabel: HighGrade | null;
  semester: 1 | 2 | null;
  subjectGroup: string | null;
  subject: string | null;
  topic: string | null;
  concept: string | null;
  method: string | null;
  result: string | null;
  limitation: string | null;
  numbers: unknown;
  sources: unknown;
  createdAt: string;
  /** 제출일(No.141). 없으면 createdAt 으로 읽는다. */
  submittedAt?: string | null;
  /** 기록 상태(No.141). 없으면 status 에서 파생한다(planned 면 plan, 그 밖은 completed). */
  recordStatus?: RecordStatus | null;
  summary?: string | null;
  reflection?: string | null;
  parentRecordId?: string | null;
  courseName?: string | null;
  entryKind?: "performance" | "deep" | "activity" | null;
};

export type RecordStatus = "completed" | "in_progress" | "plan";

export type FitSignalKey =
  | "same_subject"
  | "has_judgment"
  | "has_limitation"
  | "numbers_two_plus"
  | "self_made"
  | "too_short"
  | "repeated_topic"
  | "year_gap"
  | "aligned_signal"
  | "conflicting_signal"
  | "fills_weak_axis";

export type FitSignal = {
  key: FitSignalKey;
  hit: boolean;
  delta: number;
};

export type FitResult = {
  activityId: string;
  /** 0~100. 연동 신호가 있으면 정규화하지 않고 클램프만 한다. */
  score: number;
  signals: FitSignal[];
  /** 학생이 읽는 선정 이유 문장(명세 No.32). */
  reasons: string[];
};

export type LinkType = (typeof LINK_TYPES)[number];

export type LinkStrength = "explicit" | "implicit";
export type LinkSource = "model" | "student";

/** selfeval_record_links 한 줄의 앱 모양. */
export type RecordLink = {
  fromId: string;
  toId: string;
  type: LinkType;
  strength: LinkStrength;
  source: LinkSource;
  confirmed: boolean;
  deleted: boolean;
  note: string | null;
  quoteFrom: string | null;
  quoteTo: string | null;
};

/** 후보 목록 한 줄(pick-records list 응답). */
export type CandidateRow = {
  activity: ActivityRecordLike;
  fit: FitResult | null;
  unavailableReason: string | null;
  alreadyUsed: boolean;
  role: ActivityRole | null;
  /** 기록 상태. 없으면 completed 로 읽는다(명세 No.34). */
  recordStatus?: RecordStatus;
  /** 제출일. createdAt 으로 대신한 값이 들어간다. */
  submittedAt?: string;
  /** 핵심과의 연계 상태. 연계 확인 전이거나 실패했으면 null(명세 No.177, 196). */
  linkState?: CandidateLinkState | null;
  /** 연계 가점. 선택 순서에만 쓰고 적합도 점수에는 넣지 않는다. */
  bonus?: number;
  /** 이미 고른 기록에 없는 11항목 칸 수. 0 이면 중복이다(명세 No.178). */
  contribution?: number;
  /** 학생이 읽는 선정 이유. 쓸 수 있는 기록은 항상 한 줄 이상이다(명세 No.32). */
  selectionReasons?: string[];
};

export type CandidateLinkState = {
  linked: boolean;
  hop: number | null;
  type: LinkType | null;
  strength: LinkStrength | null;
  confirmed: boolean;
};

export type AnalysisField = (typeof ANALYSIS_FIELDS)[number];

/** 항목 값의 출처. record 는 기록에서, student 는 학생 입력, empty 는 비움. */
export type FieldSource = "record" | "student" | "empty";

export type ConflictRow = {
  kind: "numbers" | "period";
  a: { activityId: string; text: string };
  b: { activityId: string; text: string };
  /** 학생이 고른 쪽의 text. 없으면 미해결. */
  resolved: string | null;
};

export type Analysis = {
  values: Record<AnalysisField, string>;
  sources: Record<AnalysisField, FieldSource>;
  conflicts: ConflictRow[];
};

export type AnalysisSource = "model" | "student";

// ---------------------------------------------------------------------------
// 생성 본문(명세 No.44~52, No.85)
// ---------------------------------------------------------------------------

/** 근거 출처 유형(명세 No.145): P 수행평가, D 심화탐구, A 창체 활동, H 수기 메모, S 학생 입력. */
export type EvidenceSourceType = SentenceEvidence["sourceType"];

export type EvidenceItem = SentenceEvidence["item"];

export type EvidenceWeight = SentenceEvidence["weight"];

/** 문장 하나가 기댄 근거 하나. 한 문장에 여러 개를 붙일 수 있다(명세 No.145, No.85). 모양의 정본은 shared/selfeval/sections.ts 다. */
export type SentenceEvidence = z.output<typeof evidenceSchema>;

export type Sentence = z.output<typeof sentenceSchema>;

export type ParagraphRole = NonNullable<Paragraph["role"]>;

export type Paragraph = z.output<typeof paragraphSchema>;

export type GenerationSections = z.output<typeof generationSectionsSchema>;

export type CharCount = z.output<typeof charCountSchema>;

// ---------------------------------------------------------------------------
// 검증(명세 No.53~62, No.76)
// ---------------------------------------------------------------------------

// 검증 sections 의 모양 정본은 shared/selfeval/sections.ts 다.
export type VerificationSections = z.output<typeof verificationSectionsSchema>;

export type ScoreItem = VerificationSections["items"][number];

export type ScoreItemKey = ScoreItem["key"];

export type ScoreCheck = ScoreItem["checks"][number];

export type FormatCheck = VerificationSections["format"][number];

export type FormatCheckKey = FormatCheck["key"];

export type MandatoryFix = z.output<typeof mandatoryFixSchema>;

export type MandatoryFixKey = MandatoryFix["key"];

export type ReportType = "generation" | "edited" | "verification" | "final";

export type Improvement = VerificationSections["improvements"][number];

export type GrowthFit = NonNullable<VerificationSections["growthFit"]>;

/**
 * 연계 점검 한 건(명세 No.182, 190). 점수, 필수 수정, 제출 가능 판정에는 넣지 않는 경고다.
 * unused 는 선택했지만 본문이 인용하지 않은 기록이고, 나머지 칸은 비어 있다.
 * 판정을 못 낸 칸(구체물 낱말이 없음, 모델 판정 없음)은 null 이다.
 */
export type LinkCheck = NonNullable<VerificationSections["linkChecks"]>[number];

// ---------------------------------------------------------------------------
// 7항목 승격(명세 No.43, No.63)
// ---------------------------------------------------------------------------

export type PromotedRecord = {
  topic: string;
  concept: string;
  method: string;
  result: string;
  limitation: string;
  numbers: string[];
  sources: string[];
};
// ---------------------------------------------------------------------------
// 활동 기록 연계(명세 No.174~196)
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 11항목 분석(명세 No.37~43)
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 상수
// ---------------------------------------------------------------------------

// 세션 만료 일수, 단계 선점 만료, 단계 시간 예산은 브라우저와 함께 쓰는 계약 값이다.
export {
  CLAIM_STALE_SECONDS,
  SESSION_EXPIRY_DAYS,
  STEP_BUDGET_MS,
} from "../../../shared/selfeval/contract.js";
