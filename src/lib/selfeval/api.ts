import type { ReportResponse } from "@winning/core/selfeval/reportTypes.js";
import {
  type AnalyzeBodyInput,
  analyzeEditResponse,
  analyzeRunResponse,
} from "@winning/shared/selfeval/analyze.js";
import {
  type FinalizeBodyInput,
  finalizeResponse,
} from "@winning/shared/selfeval/finalize.js";
import {
  type ManualLogsListResponse,
  type ManualLogsMemoResponse,
  type ManualLogsUploadResponse,
  type manualLogsBody,
  manualLogsDeleteResponseSchema,
  manualLogsListResponseSchema,
  manualLogsMemoResponseSchema,
  manualLogsUploadResponseSchema,
} from "@winning/shared/selfeval/manual-logs.js";
import {
  pickLinkResponseSchema,
  pickListResponseSchema,
  pickManualResponseSchema,
  pickSelectResponseSchema,
} from "@winning/shared/selfeval/pick.js";
import { reportResponseSchema } from "@winning/shared/selfeval/report.js";
import { entryResponseSchema } from "@winning/shared/selfeval/reports.js";
import {
  sessionDetailResponseSchema,
  sessionDiscardResponseSchema,
  sessionResponseSchema,
} from "@winning/shared/selfeval/session.js";
import {
  type VerifyBodyInput,
  verifyResponse,
} from "@winning/shared/selfeval/verify.js";
import {
  type WriteBodyInput,
  writeEditResponse,
  writeGenerateResponse,
} from "@winning/shared/selfeval/write.js";
import type { z } from "zod";
import { requestJson } from "@/lib/selfeval/request";
import type {
  AnalysisField,
  AnalyzeEditResponse,
  AnalyzeRunResponse,
  ConflictChoice,
  EntryResponse,
  FinalizeResponse,
  LinkAddInput,
  ManualInput,
  PickLinkResponse,
  PickListResponse,
  PickManualResponse,
  PickSelectResponse,
  PromotedRecord,
  SessionDetailResponse,
  SessionInput,
  SessionResponse,
  VerifyResponse,
  WriteEditResponse,
  WriteGenerateResponse,
} from "@/lib/selfeval/types";

export type { ApiResult } from "@/lib/growth/apiResult";
export type * from "@/lib/selfeval/types";

export type ManualUploadInput =
  | { text: string }
  | { file: { mimeType: string; data: string } };

type ManualLogsInput = z.input<typeof manualLogsBody>;
type ManualMemoPatch = Omit<
  Extract<ManualLogsInput, { action: "update" }>,
  "sessionId" | "action" | "memoId"
>;

// ── 진입과 조회 ───────────────────────────────────────────────────────
/** 시작 화면과 셸이 쓰는 진입 정보(이용권, 열린 세션, 성장설계 배너, 프로필). */
export function fetchEntry(signal?: AbortSignal) {
  return requestJson<EntryResponse>("selfeval/reports", entryResponseSchema, {
    method: "GET",
    signal,
  });
}

export function fetchSessionDetail(sessionId: string, signal?: AbortSignal) {
  return requestJson<SessionDetailResponse>(
    "selfeval/reports",
    sessionDetailResponseSchema,
    { method: "GET", search: { sessionId }, signal },
  );
}

// ── 리포트(표지 + 01~05장, 명세 No.133) ───────────────────────────────
/** 저장된 리포트. 없으면 404 REPORT_NOT_FOUND. */
export function fetchReport(sessionId: string, signal?: AbortSignal) {
  return requestJson<ReportResponse>("selfeval/report", reportResponseSchema, {
    method: "GET",
    search: { sessionId },
    signal,
  });
}

/** 만들기, 다시 만들기. 같은 리비전의 완성본은 서버가 다시 만들지 않는다. 모델 호출이라 긴 타임아웃. */
export function buildReport(sessionId: string) {
  return requestJson<ReportResponse>("selfeval/report", reportResponseSchema, {
    method: "POST",
    body: { sessionId },
    ai: true,
  });
}

// ── 세션 ──────────────────────────────────────────────────────────────
export function createSession(input: SessionInput) {
  return requestJson<SessionResponse>(
    "selfeval/session",
    sessionResponseSchema,
    {
      method: "POST",
      body: { action: "create", ...input },
    },
  );
}

export function updateSession(sessionId: string, patch: Partial<SessionInput>) {
  return requestJson<SessionResponse>(
    "selfeval/session",
    sessionResponseSchema,
    {
      method: "POST",
      body: { action: "update", sessionId, ...patch },
    },
  );
}

export function discardSession(sessionId: string) {
  return requestJson("selfeval/session", sessionDiscardResponseSchema, {
    method: "POST",
    body: { action: "discard", sessionId },
  });
}

// ── 활동 선택 ─────────────────────────────────────────────────────────
const PICK_RECORDS = "selfeval/pick-records";

export function pickList(sessionId: string, signal?: AbortSignal) {
  return requestJson<PickListResponse>(PICK_RECORDS, pickListResponseSchema, {
    method: "POST",
    body: { sessionId, action: "list" },
    signal,
  });
}

export function pickSelect(
  sessionId: string,
  coreId: string,
  supportIds: string[],
) {
  return requestJson<PickSelectResponse>(
    PICK_RECORDS,
    pickSelectResponseSchema,
    {
      method: "POST",
      body: { sessionId, action: "select", coreId, supportIds },
    },
  );
}

/** 연계 판정(모델 1회). 이미 판정을 마쳤으면 저장된 연계를 돌려준다. 호출 실패여도 200 으로 linkUnchecked 를 준다. */
export function pickLink(sessionId: string) {
  return requestJson<PickLinkResponse>(PICK_RECORDS, pickLinkResponseSchema, {
    method: "POST",
    body: { sessionId, action: "link" },
    ai: true,
  });
}

export function pickDeleteLink(
  sessionId: string,
  fromId: string,
  toId: string,
) {
  return requestJson<PickLinkResponse>(PICK_RECORDS, pickLinkResponseSchema, {
    method: "POST",
    body: { sessionId, action: "delete-link", fromId, toId },
  });
}

/** 암묵 연계를 "실제로 이어서 했어요" 로 확인한다. */
export function pickConfirmLink(
  sessionId: string,
  fromId: string,
  toId: string,
) {
  return requestJson<PickLinkResponse>(PICK_RECORDS, pickLinkResponseSchema, {
    method: "POST",
    body: { sessionId, action: "confirm-link", fromId, toId },
  });
}

/** 학생이 선을 긋는다. 한 줄 설명(note)이 필수다. */
export function pickAddLink(sessionId: string, link: LinkAddInput) {
  return requestJson<PickLinkResponse>(PICK_RECORDS, pickLinkResponseSchema, {
    method: "POST",
    body: { sessionId, action: "add-link", ...link },
  });
}

export function pickManual(sessionId: string, input: ManualInput) {
  return requestJson<PickManualResponse>(
    PICK_RECORDS,
    pickManualResponseSchema,
    { method: "POST", body: { sessionId, action: "manual", input } },
  );
}

// ── 수기 수행보고 메모(명세 No.158~161) ───────────────────────────────
export type {
  ManualLogsListResponse,
  ManualLogsMemoResponse,
  ManualLogsUploadResponse,
  ManualMemo,
} from "@winning/shared/selfeval/manual-logs.js";

const MANUAL_LOGS = "selfeval/manual-logs";

export function manualLogsList(sessionId: string) {
  return requestJson<ManualLogsListResponse>(
    MANUAL_LOGS,
    manualLogsListResponseSchema,
    { method: "POST", body: { sessionId, action: "list" } },
  );
}

/** 글자를 읽는 모델을 한 번 부른다. 이용 횟수는 쓰지 않는다. */
export function manualLogsUpload(sessionId: string, input: ManualUploadInput) {
  return requestJson<ManualLogsUploadResponse>(
    MANUAL_LOGS,
    manualLogsUploadResponseSchema,
    {
      method: "POST",
      body: { sessionId, action: "upload", ...input },
      ai: true,
    },
  );
}

export function manualLogsUpdate(
  sessionId: string,
  memoId: string,
  patch: ManualMemoPatch,
) {
  return requestJson<ManualLogsMemoResponse>(
    MANUAL_LOGS,
    manualLogsMemoResponseSchema,
    { method: "POST", body: { sessionId, action: "update", memoId, ...patch } },
  );
}

export function manualLogsSetIncluded(
  sessionId: string,
  memoId: string,
  included: boolean,
) {
  return requestJson<ManualLogsMemoResponse>(
    MANUAL_LOGS,
    manualLogsMemoResponseSchema,
    {
      method: "POST",
      body: { sessionId, action: "set-included", memoId, included },
    },
  );
}

export function manualLogsDelete(sessionId: string, memoId: string) {
  return requestJson(MANUAL_LOGS, manualLogsDeleteResponseSchema, {
    method: "POST",
    body: { sessionId, action: "delete", memoId },
  });
}

// ── 분석 ──────────────────────────────────────────────────────────────
/** 모델로 11항목을 분석한다. 직접 입력 활동은 모델 없이 바로 돌아온다. */
export function analyzeRun(sessionId: string) {
  const body: AnalyzeBodyInput = { sessionId, action: "run" };
  return requestJson<AnalyzeRunResponse>(
    "selfeval/analyze",
    analyzeRunResponse,
    { method: "POST", body, ai: true },
  );
}

export function analyzeSave(
  sessionId: string,
  edits: Partial<Record<AnalysisField, string>>,
) {
  const body: AnalyzeBodyInput = { sessionId, action: "save", edits };
  return requestJson<AnalyzeEditResponse>(
    "selfeval/analyze",
    analyzeEditResponse,
    { method: "POST", body },
  );
}

export function analyzeResolveConflict(
  sessionId: string,
  index: number,
  choice: ConflictChoice,
) {
  const body: AnalyzeBodyInput = {
    sessionId,
    action: "resolve-conflict",
    index,
    choice,
  };
  return requestJson<AnalyzeEditResponse>(
    "selfeval/analyze",
    analyzeEditResponse,
    { method: "POST", body },
  );
}

// ── 생성 ──────────────────────────────────────────────────────────────
export function writeGenerate(sessionId: string) {
  const body: WriteBodyInput = { sessionId, action: "generate" };
  return requestJson<WriteGenerateResponse>(
    "selfeval/write",
    writeGenerateResponse,
    { method: "POST", body, ai: true },
  );
}

export function writeEdit(sessionId: string, paragraphs: string[]) {
  const body: WriteBodyInput = { sessionId, action: "edit", paragraphs };
  return requestJson<WriteEditResponse>("selfeval/write", writeEditResponse, {
    method: "POST",
    body,
  });
}

export function writeConfirmFeeling(sessionId: string, sentenceId: string) {
  const body: WriteBodyInput = {
    sessionId,
    action: "confirm-feeling",
    sentenceId,
  };
  return requestJson<WriteEditResponse>("selfeval/write", writeEditResponse, {
    method: "POST",
    body,
  });
}

/** 한 문장의 근거를 선택 기록과 수기 메모에서 다시 고른다(명세 No.147). */
export function writeRepickEvidence(
  sessionId: string,
  sentenceId: string,
  picks: { refId: string; item: string }[],
) {
  const body: WriteBodyInput = {
    sessionId,
    action: "repick-evidence",
    sentenceId,
    picks,
  };
  return requestJson<WriteEditResponse>("selfeval/write", writeEditResponse, {
    method: "POST",
    body,
  });
}

// ── 검증과 최종 저장 ──────────────────────────────────────────────────
export function verifySession(sessionId: string) {
  const body: VerifyBodyInput = { sessionId };
  return requestJson<VerifyResponse>("selfeval/verify", verifyResponse, {
    method: "POST",
    body,
    ai: true,
  });
}

export function finalizeSession(
  sessionId: string,
  promoted: PromotedRecord,
  fulfillsPlanItem?: boolean,
  acknowledgeMandatory?: boolean,
) {
  const body: FinalizeBodyInput = {
    sessionId,
    promoted,
    ...(fulfillsPlanItem === undefined ? {} : { fulfillsPlanItem }),
    ...(acknowledgeMandatory === true ? { acknowledgeMandatory } : {}),
  };
  return requestJson<FinalizeResponse>("selfeval/finalize", finalizeResponse, {
    method: "POST",
    body,
  });
}
