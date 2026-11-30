// HTTP 를 넘지 않고 api 도메인 둘 이상이 쓰는 서버 타입. 한 도메인만 쓰는 타입은 그 도메인에, HTTP 를 넘는 타입은 shared/ 의 zod 스키마에 둔다.
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Tables } from "../../src/types/database.types.js";
import type { PlanItemRow } from "./growth/plan/types.js";
import type { BaseVariables } from "./hono/factory.js";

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
