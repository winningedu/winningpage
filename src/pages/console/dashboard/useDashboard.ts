// GET /api/console/dashboard. 조회 조건이 바뀌면 다시 읽는다.

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/http/client";
import { dashboardResponseSchema } from "../../../../shared/console/dashboard.js";

export type { DashboardStats } from "../../../../shared/console/dashboard.js";
export type { ServiceKey } from "../../../../shared/console/students.js";

export interface DashboardFilterValue {
  grade: string;
  groupId: string;
  classId: string;
}

export function useDashboard(filter: DashboardFilterValue) {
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
