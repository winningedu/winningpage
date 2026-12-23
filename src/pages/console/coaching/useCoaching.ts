// W9 자료. 학생 목록과 학생 한 명의 코칭 결과를 따로 읽는다(목록이 먼저 와야 처음 열 학생이 정해진다).

import { skipToken, useQuery } from "@tanstack/react-query";
import { coachingReportResponseSchema } from "@winning/shared/console/coaching/report.js";
import { coachingServiceResponseSchema } from "@winning/shared/console/coaching/service.js";
import { coachingStudentsResponseSchema } from "@winning/shared/console/coaching/students.js";
import { coachingResponseSchema } from "@winning/shared/console/coaching.js";
import { ApiError, api } from "@/lib/http/client";
import type { ServiceKey } from "@/pages/console/coaching/types";

/** q 가 있으면 서버가 실명으로 거른 목록이다(학교 관리자 이름 검색, 성과 이름 전체 일치). */
export function useCoachingStudents(q = "") {
  return useQuery({
    queryKey: ["console", "coaching", "students", q],
    queryFn: ({ signal }) =>
      api
        .get("console/coaching/students", {
          signal,
          ...(q ? { searchParams: { q } } : {}),
        })
        .json(coachingStudentsResponseSchema),
    retry: false,
  });
}

export function useCoaching(studentId: string | null) {
  return useQuery({
    queryKey: ["console", "coaching", studentId],
    queryFn:
      studentId === null
        ? skipToken
        : ({ signal }) =>
            api
              .get("console/coaching", { signal, searchParams: { studentId } })
              .json(coachingResponseSchema),
    retry: false,
  });
}

export function useServiceDetail(studentId: string, service: ServiceKey) {
  return useQuery({
    queryKey: ["console", "coaching", studentId, "service", service],
    queryFn: async ({ signal }) =>
      (
        await api
          .get("console/coaching/service", {
            signal,
            searchParams: { studentId, service },
          })
          .json(coachingServiceResponseSchema)
      ).detail,
    retry: false,
  });
}

/** 리포트를 열 때마다 서버가 열람 로그를 남기므로 다시 읽어 오지 않고 캐시도 두지 않는다. */
export function useReport(
  studentId: string,
  service: ServiceKey,
  itemId?: string,
  period?: string,
) {
  return useQuery({
    queryKey: [
      "console",
      "coaching",
      studentId,
      "report",
      service,
      itemId,
      period,
    ],
    gcTime: 0,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      try {
        return await api
          .get("console/coaching/report", {
            signal,
            searchParams: {
              studentId,
              service,
              ...(itemId === undefined ? {} : { itemId }),
              ...(period === undefined ? {} : { period }),
            },
          })
          .json(coachingReportResponseSchema);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    retry: false,
    refetchOnWindowFocus: false,
  });
}
