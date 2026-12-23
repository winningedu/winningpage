// 심화탐구 세션 화면의 서버 호출. 응답 모양은 zod 로 검증하고, 조회는 react-query 키로 묶는다.

import {
  type InquiryGrantInput,
  inquiryGrantResultSchema,
  inquiryRecoverResultSchema,
} from "@winning/shared/inquiry-ops/contract.js";
import {
  inquirySession,
  inquirySessionsPage,
} from "@winning/shared/inquiry-session/contract.js";
import { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";
import type { InquirySessionsSearch } from "@/pages/admin/inquiry/query";

export const inquirySessionKeys = {
  all: ["admin", "inquirySessions"] as const,
  list: (params: InquirySessionsSearch) =>
    [...inquirySessionKeys.all, "list", params] as const,
  detail: (id: string) => [...inquirySessionKeys.all, "detail", id] as const,
};

export function fetchInquirySessions(
  params: InquirySessionsSearch,
  signal?: AbortSignal,
) {
  return api
    .get("admin/inquiry-sessions", {
      searchParams: {
        ...(params.status ? { status: params.status } : {}),
        ...(params.q ? { q: params.q } : {}),
        page: params.page,
        pageSize: params.pageSize,
      },
      ...(signal ? { signal } : {}),
    })
    .json(inquirySessionsPage);
}

export function fetchInquirySession(id: string, signal?: AbortSignal) {
  return api
    .get(
      `admin/inquiry-sessions/${encodeURIComponent(id)}`,
      signal ? { signal } : {},
    )
    .json(inquirySession);
}

const inquiryGrantKey = idempotencyKey();

export async function postInquiryGrant(body: InquiryGrantInput) {
  const call = inquiryGrantKey.start("admin/inquiry-grant", body);
  const result = await api
    .post("admin/inquiry-grant", { json: body, headers: call.headers })
    .json(inquiryGrantResultSchema);
  call.done();
  return result;
}

const inquiryRecoverKey = idempotencyKey();

export async function postInquiryRecover(sessionId: string) {
  const json = { sessionId };
  const call = inquiryRecoverKey.start("admin/inquiry-recover", json);
  const result = await api
    .post("admin/inquiry-recover", { json, headers: call.headers })
    .json(inquiryRecoverResultSchema);
  call.done();
  return result;
}

/** 서버가 준 problem detail 을 그대로 보여주고, 응답을 읽지 못한 실패만 일반 문구로 대신한다. */
export function inquiryErrorText(error: unknown): string {
  return error instanceof ApiError ? error.detail : "요청에 실패했습니다.";
}
