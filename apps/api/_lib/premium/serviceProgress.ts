// 서비스 6종의 작성 전, 진행, 완료 판정. 콘솔 학생 목록, 종합현황표, 학생 MY서비스가 이 함수만 쓴다.
// 지정 전에 만든 기록도 센다. 세션의 draft 는 작성 전, archived 는 세지 않는다(serviceSummary 의 판정과 같다).
// 완료 상태가 기록에 없는 서비스는 학습진단은 리포트가 있음, 목표관리는 목표 설정이 끝남(active, paused)을 완료로 본다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ServiceKey } from "@winning/shared/console/students.js";
import type { PremiumReport } from "@winning/shared/premium/myServices.js";
import type { ServiceProgress } from "@winning/shared/premium/serviceProgress.js";
import { readAll } from "#api/_lib/console/directory.js";
import { readByStudentChunks } from "#api/_lib/console/extraClasses.js";

interface ProgressRecord {
  profile_id: string;
  status?: string;
  issued_at?: string | null;
  survey_saved_at?: string | null;
  id?: string;
  attempt_id?: string;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
  onboarded_at?: string | null;
}

/** 완료된 리포트 한 건. createdAt 은 학부모 열람 구간을 만드는 데만 쓴다. */
interface CompletedReport extends Omit<PremiumReport, "stage"> {
  createdAt: string;
}

interface ReportRef {
  id: string | null;
  completedAt: string | undefined;
}

type Judge = (row: ProgressRecord) => ServiceProgress;

interface ProgressSource {
  key: ServiceKey;
  table: string;
  columns: string;
  orderBy: string;
  judge: Judge;
  /** done 인 행에서 결과 화면의 id 와 완성 시각을 읽는다. done 이 될 수 없는 원본에는 없다. */
  report?: (row: ProgressRecord) => ReportRef;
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
    columns: "profile_id, attempt_id, created_at",
    orderBy: "attempt_id",
    judge: () => "done",
    report: (row) => ({
      id: row.attempt_id ?? null,
      completedAt: row.created_at,
    }),
  },
  {
    key: "goal",
    table: "goal_students",
    columns: "profile_id, status, created_at, onboarded_at",
    orderBy: "profile_id",
    judge: (row) => (row.status === "awaiting_cuts" ? "in_progress" : "done"),
    // 목표관리 리포트는 저장하지 않고 볼 때 계산하므로 id 가 없다.
    report: (row) => ({
      id: null,
      completedAt: row.onboarded_at ?? row.created_at,
    }),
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
    columns: "profile_id, status, id, created_at, issued_at",
    orderBy: "id",
    // 발행한 리포트는 새 설문으로 archived 가 되어도 완료다.
    judge: (row) => (row.issued_at ? "done" : session(row)),
    report: (row) => ({
      id: row.id ?? null,
      completedAt: row.issued_at ?? row.created_at,
    }),
  },
  ...(["performance", "selfeval", "inquiry"] as const).map((key) => ({
    key,
    table: `${key}_sessions`,
    // 수행평가 세션에는 완료 시각 컬럼이 없다.
    columns:
      key === "performance"
        ? "profile_id, status, id, created_at, updated_at"
        : "profile_id, status, id, created_at, updated_at, completed_at",
    orderBy: "id",
    judge: session,
    report: (row: ProgressRecord) => ({
      id: row.id ?? null,
      completedAt: row.completed_at ?? row.updated_at,
    }),
  })),
];

const RANK: Record<ServiceProgress, number> = {
  not_started: 0,
  in_progress: 1,
  done: 2,
};

function readRecords(
  admin: SupabaseClient,
  { table, columns, orderBy }: ProgressSource,
  studentIds: string[],
): Promise<ProgressRecord[]> {
  return readByStudentChunks(studentIds, (chunk) =>
    readAll<ProgressRecord>(
      admin,
      table,
      columns,
      (q) => q.in("profile_id", chunk),
      orderBy,
    ),
  );
}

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
    SOURCES.map(async (source) => {
      const { key, judge } = source;
      for (const row of await readRecords(admin, source, studentIds)) {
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

/** 한 학생의 완료된 리포트, 최신순. 완료 판정은 위의 상태와 같은 것을 쓴다. */
export async function loadCompletedReports(
  admin: SupabaseClient,
  studentId: string,
): Promise<CompletedReport[]> {
  const reports = await Promise.all(
    SOURCES.map(async (source) => {
      const { key, judge, report } = source;
      if (!report) return [];
      const rows = await readRecords(admin, source, [studentId]);
      return rows
        .filter((row) => judge(row) === "done")
        .map((row) => {
          const { id, completedAt } = report(row);
          const createdAt = row.created_at as string;
          return {
            service: key,
            id,
            createdAt,
            completedAt: completedAt ?? createdAt,
          };
        });
    }),
  );
  return reports
    .flat()
    .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
}
