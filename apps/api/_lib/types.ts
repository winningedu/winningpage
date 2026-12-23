// HTTP 를 넘지 않고 api 도메인 둘 이상이 쓰는 서버 타입. 한 도메인만 쓰는 타입은 그 도메인에, HTTP 를 넘는 타입은 packages/shared/ 의 zod 스키마에 둔다.
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database, Tables } from "@winning/core/db/database.types.js";
import type {
  ModelCallRow,
  RetrievalRow,
} from "#api/_lib/ai/telemetry/trace.js";
import type { PlanItemRow } from "#api/_lib/growth/plan/types.js";
import type { BaseVariables } from "#api/_lib/hono/factory.js";

/** 로그인한 사용자 라우트(user() 미들웨어 뒤). 인증을 통과한 핸들러만 읽으므로 user, token 은 undefined 가 아니다. */
export interface UserEnv {
  Variables: BaseVariables & {
    user: User;
    token: string;
    supabaseAdmin: SupabaseClient;
    /** X-Time-Zone 헤더가 있고 유효할 때만 있다. */
    timeZone: string | undefined;
  };
}

/** 섹션 폼이 파일을 올리는 필드 하나. 키는 엔진 필드 키다(registry.drift.test.ts 가 브라우저 config 와 맞춘다). */
export interface UploadField {
  kind: "image" | "file";
  /** 저장 때 banners 버킷에서 옮겨 갈 폴더. */
  folder: string;
  /** 허용 확장자(점 없이 소문자). 파일 필드에만 쓴다. */
  accept?: readonly string[];
  /** 필드별 크기 한도(byte). 없으면 MAX_UPLOAD_BYTES. */
  maxBytes?: number;
}

export type Db = SupabaseClient;

type Nullable<T> = T | null | undefined;

export type CompleteFailureCode =
  | "ITEM_NOT_FOUND"
  | "REPORT_NOT_COMPLETED"
  | "REF_NOT_FOUND"
  | "PROGRAM_MISMATCH"
  | "CONFLICT";

export interface CompleteInput {
  itemId: string;
  program: "self" | "deep";
  refId: string;
  nowIso?: string;
}

export type CompleteResult =
  | { ok: true; changed: boolean; reason?: string; item: PlanItemRow }
  | { ok: false; code: CompleteFailureCode; message: string };

export type ReportListRow = Pick<
  Tables<"growth_reports">,
  | "id"
  | "profile_id"
  | "status"
  | "current_step"
  | "track"
  | "issued_at"
  | "last_activity_at"
  | "ledger_id"
  | "ledger_reversed_at"
> & { step_state: unknown };

export interface ProfileSummary {
  name: string | null;
  email: string | null;
}

export interface AiCallEntry {
  kind: "generate" | "embed";
  model: string;
  startedAt: number;
  latencyMs: number;
  transportAttempt: number;
  status: "ok" | "error";
  errorCode?: string | null;
  errorMessage?: string | null;
  finishReason?: string | null;
  usage?: {
    promptTokens?: Nullable<number>;
    outputTokens?: Nullable<number>;
    cachedTokens?: Nullable<number>;
    thoughtsTokens?: Nullable<number>;
    totalTokens?: Nullable<number>;
  };
  inputChars?: number | null;
  outputChars?: number | null;
}

export interface AiSearchEntry {
  kind: "knowledge" | "student_history";
  knowledgeType?: string | null;
  threshold?: number | null;
  matchCountRequested?: number | null;
  rawHits?: number | null;
  packedHits?: number | null;
  topScore?: number | null;
  source?: "hybrid" | "vector" | "keyword" | "none" | null;
  degraded: boolean;
  injectedChars?: number | null;
  embedMs?: number | null;
  startedAt: number;
  latencyMs: number;
  status: "ok" | "error";
  errorMessage?: string | null;
  hitResourceIds?: string[] | null;
}

/** fork 로 만든 호출 단위 핸들이 부모 ctx 위에 덮어쓸 값. */
export interface AiTraceForkMeta {
  step?: string | null;
  callKey?: string | null;
  attempt?: number;
  retryReason?: string | null;
}

/** 한 요청의 AI 호출 계기판 핸들(apps/api/_lib/ai/telemetry/trace.ts createAiTrace). 여러 도메인 라우트가 받아 넘긴다. */
export interface AiTrace {
  readonly traceId: string;
  readonly attempt: number;
  /** 부모는 자식 것까지 모든 행, 자식은 자기가 기록한 행이다. */
  readonly calls: readonly ModelCallRow[];
  readonly searches: readonly RetrievalRow[];
  beginAttempt(reason: string | null): void;
  recordCall(entry: AiCallEntry): void;
  annotateLastCall(a: {
    validation: "ok" | "failed";
    issueCodes?: string[];
  }): void;
  recordSearch(entry: AiSearchEntry): void;
  recordCitations(resourceIds: string[]): void;
  /**
   * 동시에 도는 호출 하나를 위한 자식 핸들. 자식 행은 부모 행 목록에 함께 쌓이고,
   * 자식의 annotateLastCall 은 그 자식이 기록한 행에만 닿는다.
   */
  fork(meta: AiTraceForkMeta): AiTrace;
  flush(
    db: SupabaseClient<Database>,
    opts?: { timeoutMs?: number },
  ): Promise<{ ok: boolean; calls: number; searches: number }>;
}

/** 권한 변경 라우트가 감사 행에 더하는 값. 라우트가 허용 필드만 골라 넣는다. */
export interface AuditDetail {
  /** 서버가 정한 대상 id. 있으면 경로 값보다 먼저 쓴다. */
  targetId?: string;
  reason?: string;
  /** 내보낸 행 수. */
  rowCount?: number;
  /** 쓰기 전에 읽은 값. 응답 상태와 상관없이 싣는다. */
  before?: Record<string, unknown>;
  /** 저장한 값. 2xx 응답에만 싣는다. */
  after?: Record<string, unknown>;
  /** 대상의 그때 이름(권한 묶음은 묶음 이름, 관리자는 이메일과 이름). */
  target?: string | { email: string | null; name: string | null };
}

/** 이용권을 무엇으로 쓰는가. 기관 한도(tenant) 또는 개인 이용권(personal). */
export type UsageBasis = "tenant" | "personal";

/** 차감의 근거가 된 작업. 이미 어디서 차감했는지 물을 때 쓴다. */
export interface ChargedSource {
  kind:
    | "diagnosis_attempt"
    | "growth_report"
    | "inquiry_session"
    | "performance_session"
    | "selfeval_session";
  id: string;
}
