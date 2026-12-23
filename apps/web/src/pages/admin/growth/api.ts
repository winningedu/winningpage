// 성장설계 회차 화면의 서버 호출. 응답 모양은 zod 로 검증하고, 조회는 react-query 키로 묶는다.

import {
  type GrowthGrantInput,
  growthGrantResultSchema,
  growthRecoverResultSchema,
} from "@winning/shared/growth-ops/contract.js";
import {
  growthReport,
  growthReportsPage,
} from "@winning/shared/growth-report/contract.js";
import { z } from "zod";
import { ApiError, api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";
import type { GrowthReportsSearch } from "@/pages/admin/growth/query";

export const growthReportKeys = {
  all: ["admin", "growthReports"] as const,
  list: (params: GrowthReportsSearch) =>
    [...growthReportKeys.all, "list", params] as const,
  detail: (id: string) => [...growthReportKeys.all, "detail", id] as const,
};

export function fetchGrowthReports(
  params: GrowthReportsSearch,
  signal?: AbortSignal,
) {
  return api
    .get("admin/growth-reports", {
      searchParams: {
        ...(params.status ? { status: params.status } : {}),
        ...(params.q ? { q: params.q } : {}),
        page: params.page,
        pageSize: params.pageSize,
      },
      ...(signal ? { signal } : {}),
    })
    .json(growthReportsPage);
}

export function fetchGrowthReport(id: string, signal?: AbortSignal) {
  return api
    .get(
      `admin/growth-reports/${encodeURIComponent(id)}`,
      signal ? { signal } : {},
    )
    .json(growthReport);
}

const growthGrantKey = idempotencyKey();

export async function postGrowthGrant(body: GrowthGrantInput) {
  const call = growthGrantKey.start("admin/growth-grant", body);
  const result = await api
    .post("admin/growth-grant", { json: body, headers: call.headers })
    .json(growthGrantResultSchema);
  call.done();
  return result;
}

const growthRecoverKey = idempotencyKey();

export async function postGrowthRecover(reportId: string) {
  const json = { reportId };
  const call = growthRecoverKey.start("admin/growth-recover", json);
  const result = await api
    .post("admin/growth-recover", { json, headers: call.headers })
    .json(growthRecoverResultSchema);
  call.done();
  return result;
}

/** 서버가 준 problem detail 을 그대로 보여주고, 응답을 읽지 못한 실패만 일반 문구로 대신한다. */
export function growthErrorText(error: unknown): string {
  return error instanceof ApiError ? error.detail : "요청에 실패했습니다.";
}
