// W8 서비스별 현황표의 서비스마다 다른 열 값. 쪽에 보이는 학생만 읽는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadDiagnosisStatus } from "#api/_lib/console/diagnosisStatus.js";
import { loadGoalStatus } from "#api/_lib/console/goalStatus.js";
import { loadGrowthStatus } from "#api/_lib/console/growthStatus.js";
import { loadPerformanceStatus } from "#api/_lib/console/performanceStatus.js";
import {
  loadInquiryStatus,
  loadSelfevalStatus,
} from "#api/_lib/console/sessionStatus.js";
import type { ServiceKey } from "#api/_lib/console/types.js";

type Detail = Record<string, unknown>;

// 서비스마다 값의 모양이 달라 응답에서는 열 이름과 값의 맵으로 다룬다.
const asDetails = (status: Map<string, object>): Map<string, Detail> =>
  new Map(
    [...status].map(([id, value]) => [
      id,
      Object.fromEntries(Object.entries(value)),
    ]),
  );

export async function loadServiceDetail(
  admin: SupabaseClient,
  service: ServiceKey,
  studentIds: string[],
): Promise<Map<string, Detail>> {
  switch (service) {
    case "diagnosis":
      return asDetails(await loadDiagnosisStatus(admin, studentIds));
    case "goal":
      return asDetails(
        await loadGoalStatus(admin, studentIds, new Date(), { streak: true }),
      );
    case "growth":
      return asDetails(await loadGrowthStatus(admin, studentIds));
    case "performance":
      return asDetails(await loadPerformanceStatus(admin, studentIds));
    case "selfeval":
      return asDetails(await loadSelfevalStatus(admin, studentIds));
    case "inquiry":
      return asDetails(await loadInquiryStatus(admin, studentIds));
  }
}
