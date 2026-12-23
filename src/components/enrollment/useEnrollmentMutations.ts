// 학생 학적 요청(스스로 입력, 수정요청, 소속코드 확인과 이동). 응답은 packages/shared/enrollment 의 스키마로 읽고,
// 실패는 ApiError 로 온다. 서버가 응답한 실패는 그 문구를, 응답이 없거나 읽지 못한 실패는 일반 문구를 보인다.

import { useMutation } from "@tanstack/react-query";
import {
  type joinTenantFields,
  joinTenantResponse,
} from "@winning/shared/enrollment/join-tenant.js";
import { joinTenantLookupResponse } from "@winning/shared/enrollment/join-tenant-lookup.js";
import { requestChangeResponse } from "@winning/shared/enrollment/request-change.js";
import {
  type enrollmentFields,
  selfAssignResponse,
} from "@winning/shared/enrollment/self-assign.js";
import type { z } from "zod";
import { requireSession } from "@/components/enrollment/requireSession";
import { ApiError, api } from "@/lib/http/client";

export type EnrollmentEndpoint = "self-assign" | "request-change";

const SUBMIT_FAILED = "저장하지 못했어요. 잠시 후 다시 시도해 주세요.";

const RESPONSE = {
  "self-assign": selfAssignResponse,
  "request-change": requestChangeResponse,
} as const;

/** 서버가 problem 으로 답한 실패는 그 문구, 그 밖(응답 없음, 본문 없는 HTTP 오류, 계약 불일치)은 일반 문구다. */
export function enrollmentErrorMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    error.status !== null &&
    !error.code.startsWith("HTTP_")
  ) {
    return error.detail;
  }
  return SUBMIT_FAILED;
}

/** 학년도 전환 뒤 직접 입력(self-assign)과 마이페이지 수정요청(request-change)이 같이 쓴다. */
export function useSubmitEnrollment(endpoint: EnrollmentEndpoint) {
  return useMutation({
    mutationFn: async (input: z.input<typeof enrollmentFields>) => {
      await requireSession();
      return api
        .post(`enrollment/${endpoint}`, { json: input })
        .json(RESPONSE[endpoint]);
    },
  });
}

/** 기타 소속 학생이 소속코드로 옮길 기관을 확인한다(결정 96). */
export function useLookupJoinTenant() {
  return useMutation({
    mutationFn: async (code: string) => {
      await requireSession();
      return api
        .post("enrollment/join-tenant-lookup", { json: { code } })
        .json(joinTenantLookupResponse);
    },
  });
}

/** 소속코드로 기관을 옮기고 학적(학년, 반, 번호, 그룹)을 받는다(결정 96, 98.10). */
export function useJoinTenant() {
  return useMutation({
    mutationFn: async (input: z.input<typeof joinTenantFields>) => {
      await requireSession();
      return api
        .post("enrollment/join-tenant", { json: input })
        .json(joinTenantResponse);
    },
  });
}
