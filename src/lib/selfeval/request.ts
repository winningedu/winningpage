// 자기평가서 브라우저 요청 도우미. api.ts 의 엔드포인트 함수가 쓴다.
import { SchemaValidationError } from "ky";
import type { z } from "zod";
import { getAuthHeader } from "../apiFetch";
import { type ApiResult, GENERIC_ERROR_MESSAGE } from "../growth/apiResult";
import { ApiError, api } from "../http/client";
import { AI_CALL_TIMEOUT_MS } from "../performance/apiClient";

interface JsonRequestOptions {
  method: "GET" | "POST";
  /** 쿼리스트링으로 보낼 값. */
  search?: Record<string, string>;
  body?: unknown;
  /** true 면 모델 호출용 70초 타임아웃을 쓴다. */
  ai?: boolean;
  /** react-query 의 queryFn 이 넘기는 취소 신호. */
  signal?: AbortSignal | undefined;
}

// ── 옮긴 엔드포인트(Hono, RFC 9457 problem) ─────────────────────────────
// 응답은 계약 스키마(shared/selfeval)로 읽고, 실패는 같은 ApiResult 로 돌려 화면이 그대로 쓴다.
//   problem 의 type, title, status, detail, instance, code 를 뺀 확장 멤버(openSessionId, tenantReason, errors 등)가 extra 다.
const PROBLEM_STANDARD_MEMBERS = new Set([
  "type",
  "title",
  "status",
  "detail",
  "instance",
  "code",
]);

function problemExtra(
  problem: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!problem) return undefined;
  const entries = Object.entries(problem).filter(
    ([key]) => !PROBLEM_STANDARD_MEMBERS.has(key),
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function problemResult(
  error: unknown,
): Exclude<ApiResult<never>, { kind: "ok" }> {
  if (error instanceof ApiError) {
    if (error.status === null) {
      if (error.code === "TIMEOUT") return { kind: "timeout" };
      return {
        kind: "error",
        status: 0,
        code: "NETWORK",
        message: GENERIC_ERROR_MESSAGE,
      };
    }
    const extra = problemExtra(error.problem);
    return {
      kind: "error",
      status: error.status,
      code: error.code,
      message: error.detail,
      ...(extra ? { extra } : {}),
    };
  }
  // 계약과 서버 응답이 어긋난 것이다(버그). normalizeApiResult 의 INVALID_RESPONSE 와 같게 낸다.
  if (error instanceof SchemaValidationError) {
    return {
      kind: "error",
      status: 200,
      code: "INVALID_RESPONSE",
      message: GENERIC_ERROR_MESSAGE,
    };
  }
  return {
    kind: "error",
    status: 0,
    code: "NETWORK",
    message: GENERIC_ERROR_MESSAGE,
  };
}

/** 옮긴 엔드포인트용 요청. path 는 /api 뒤의 경로다(예: "selfeval/reports"). */
export async function requestJson<T>(
  path: string,
  schema: z.ZodType<T>,
  { method, search, body, ai = false, signal }: JsonRequestOptions,
): Promise<ApiResult<T>> {
  if (!(await getAuthHeader())) {
    return {
      kind: "error",
      status: 401,
      code: "UNAUTHENTICATED",
      message: "로그인이 필요해요.",
    };
  }
  try {
    const data = await api(path, {
      method,
      ...(search ? { searchParams: search } : {}),
      ...(body === undefined ? {} : { json: body }),
      ...(ai ? { timeout: AI_CALL_TIMEOUT_MS } : {}),
      ...(signal ? { signal } : {}),
    }).json(schema);
    return { kind: "ok", data };
  } catch (error) {
    return problemResult(error);
  }
}
