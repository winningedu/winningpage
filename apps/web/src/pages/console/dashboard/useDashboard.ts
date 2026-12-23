// GET /api/console/dashboard. 조회 조건이 바뀌면 다시 읽는다.

import { useQuery } from "@tanstack/react-query";
import { dashboardResponseSchema } from "@winning/shared/console/dashboard.js";
import { api } from "@/lib/http/client";

export type { DashboardStats } from "@winning/shared/console/dashboard.js";
export type { ServiceKey } from "@winning/shared/console/students.js";

export function useDashboard(filter: {
  grade: string;
  groupId: string;
  classId: string;
}) {
  return useQuery({
    queryKey: ["console", "dashboard", filter],
    queryFn: ({ signal }) =>
      api
        .get("console/dashboard", {
          signal,
          searchParams: {
            ...(filter.grade && { grade: filter.grade }),
            ...(filter.groupId && { groupId: filter.groupId }),
            ...(filter.classId && { classId: filter.classId }),
          },
        })
        .json(dashboardResponseSchema),
    retry: false,
  });
}
