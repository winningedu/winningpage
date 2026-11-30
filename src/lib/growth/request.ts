// 성장설계 브라우저 요청 도우미. api.ts 의 엔드포인트 함수가 쓴다.
// 응답은 계약 스키마(shared/growth)로 읽고, 실패는 ApiResult 로 돌려 화면이 그대로 쓴다(예외를 던지지 않는다).
//   problem 의 type, title, status, detail, instance, code 를 뺀 확장 멤버(attempts, issues, progress, terminal, open 등)가 extra 다.
import { SchemaValidationError } from "ky";
import type { z } from "zod";
import { getAuthHeader } from "../apiFetch";
import { ApiError, api } from "../http/client";
import { AI_CALL_TIMEOUT_MS } from "../performance/apiClient";
import { type ApiResult, GENERIC_ERROR_MESSAGE } from "./apiResult";

interface JsonRequestOptions {
  method: "GET" | "POST" | "PATCH";
  /** 쿼리스트링으로 보낼 값. */
  search?: Record<string, string>;
  body?: unknown;
  /** true 면 모델 호출용 70초 타임아웃을 쓴다. */
  ai?: boolean;
  /** react-query 의 queryFn 이 넘기는 취소 신호. */
  signal?: AbortSignal | undefined;
}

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

function failureResult(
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
  // 계약과 서버 응답이 어긋난 것이다(버그). 화면에는 일반 오류로 보인다.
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

/** path 는 /api 뒤의 경로다(예: "growth/survey"). */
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
    return failureResult(error);
  }
}
