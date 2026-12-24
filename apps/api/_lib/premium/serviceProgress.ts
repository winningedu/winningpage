// 서비스 6종의 작성 전, 진행, 완료 판정. 콘솔 학생 목록, 종합현황표, 학생 MY서비스가 이 함수만 쓴다.
// 지정 전에 만든 기록도 센다. 세션의 draft 는 작성 전, archived 는 세지 않는다(serviceSummary 의 판정과 같다).
// 완료 상태가 기록에 없는 서비스는 학습진단은 리포트가 있음, 목표관리는 목표 설정이 끝남(active, paused)을 완료로 본다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ServiceKey } from "@winning/shared/console/students.js";
import type { ServiceProgress } from "@winning/shared/premium/serviceProgress.js";
import { readAll } from "#api/_lib/console/directory.js";
import { readByStudentChunks } from "#api/_lib/console/extraClasses.js";

interface ProgressRecord {
  profile_id: string;
  status?: string;
  issued_at?: string | null;
  survey_saved_at?: string | null;
}

type Judge = (row: ProgressRecord) => ServiceProgress;

interface ProgressSource {
  key: ServiceKey;
  table: string;
  columns: string;
  orderBy: string;
  judge: Judge;
}

const session: Judge = (row) => {
  if (row.status === "completed") return "done";
  return row.status === "in_progress" ? "in_progress" : "not_started";
};

const SOURCES: ProgressSource[] = [
  {
    key: "diagnosis",
    table: "diagnosis_attempts",
    columns: "profile_id",
    orderBy: "id",
    judge: () => "in_progress",
  },
  {
    key: "diagnosis",
    table: "diagnosis_reports",
    columns: "profile_id",
    orderBy: "attempt_id",
    judge: () => "done",
  },
  {
    key: "goal",
    table: "goal_students",
    columns: "profile_id, status",
    orderBy: "profile_id",
    judge: (row) => (row.status === "awaiting_cuts" ? "in_progress" : "done"),
  },
  {
    key: "growth",
    table: "growth_profiles",
    columns: "profile_id, survey_saved_at",
    orderBy: "profile_id",
    judge: (row) => (row.survey_saved_at ? "in_progress" : "not_started"),
  },
  {
    key: "growth",
    table: "growth_reports",
    columns: "profile_id, status, issued_at",
    orderBy: "id",
    // 발행한 리포트는 새 설문으로 archived 가 되어도 완료다.
    judge: (row) => (row.issued_at ? "done" : session(row)),
  },
  ...(["performance", "selfeval", "inquiry"] as const).map((key) => ({
    key,
    table: `${key}_sessions`,
    columns: "profile_id, status",
    orderBy: "id",
    judge: session,
  })),
];

const RANK: Record<ServiceProgress, number> = {
  not_started: 0,
  in_progress: 1,
  done: 2,
};

/** 학생별 6종의 상태. 같은 서비스의 기록이 여럿이면 가장 앞선 상태다. */
export async function loadServiceProgress(
  admin: SupabaseClient,
  studentIds: string[],
): Promise<Map<string, Record<ServiceKey, ServiceProgress>>> {
  const progress = new Map(
    studentIds.map((id) => [
      id,
      {
        diagnosis: "not_started",
        goal: "not_started",
        growth: "not_started",
        performance: "not_started",
        selfeval: "not_started",
        inquiry: "not_started",
      } as Record<ServiceKey, ServiceProgress>,
    ]),
  );
  await Promise.all(
    SOURCES.map(async ({ key, table, columns, orderBy, judge }) => {
      const rows = await readByStudentChunks(studentIds, (chunk) =>
        readAll<ProgressRecord>(
          admin,
          table,
          columns,
          (q) => q.in("profile_id", chunk),
          orderBy,
        ),
      );
      for (const row of rows) {
        const services = progress.get(row.profile_id);
        const value = judge(row);
        if (services && RANK[value] > RANK[services[key]]) {
          services[key] = value;
        }
      }
    }),
  );
  return progress;
}
