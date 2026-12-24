// 프리미엄 기관 콘솔 학생 목록의 프리미엄 칸과 서비스 상태 필터.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import type { ServiceKey } from "@winning/shared/console/students.js";
import type { ServiceProgress } from "@winning/shared/premium/serviceProgress.js";
import { readAll } from "#api/_lib/console/directory.js";
import { readByStudentChunks } from "#api/_lib/console/extraClasses.js";
import { premiumDday } from "#api/_lib/premium/dday.js";

type Progress = Map<string, Record<ServiceKey, ServiceProgress>>;

type DesignationRow = Pick<
  Tables<"premium_designations">,
  "student_id" | "end_date" | "time_zone" | "released_at"
>;

// 상태 필터는 학생이 직접 하는 3종만 본다(목업 v17).
const STUDENT_SERVICES = ["performance", "selfeval", "inquiry"] as const;

export const hasServiceIn = (
  progress: Progress,
  studentId: string,
  status: ServiceProgress,
): boolean =>
  STUDENT_SERVICES.some((key) => progress.get(studentId)?.[key] === status);

/** 학생별 이용 종료일까지 남은 날. 이 기관의 해제되지 않은 지정 기록이 없는 학생은 맵에 없다. */
export async function loadConsoleDdays(
  admin: SupabaseClient,
  tenantId: string,
  studentIds: string[],
): Promise<Map<string, number | null>> {
  const rows = await readByStudentChunks(studentIds, (chunk) =>
    readAll<DesignationRow>(
      admin,
      "premium_designations",
      "student_id, end_date, time_zone, released_at",
      (q) => q.eq("tenant_id", tenantId).in("student_id", chunk),
    ),
  );
  const open = rows.filter((row) => row.released_at === null);
  return new Map(
    open.map((row) => [
      row.student_id,
      premiumDday(
        { endDate: row.end_date, timeZone: row.time_zone },
        "consultant",
      ),
    ]),
  );
}

export const doneCount = (progress: Progress, studentId: string): number =>
  Object.values(progress.get(studentId) ?? {}).filter((v) => v === "done")
    .length;
