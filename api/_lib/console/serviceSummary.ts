// W6a 서비스별 요약 한 줄(교 #37). 서비스마다 그 학생의 기록에서 읽고, 기록이 없으면 null 이다(문구를 지어내지 않는다).
// 수행평가의 "피드백 대기"처럼 저장된 자료가 없는 항목은 싣지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import { summarizeReport } from "#api/_lib/console/diagnosisStatus.js";
import { type ReadBuilder, readAll } from "#api/_lib/console/directory.js";
import type { ServiceKey } from "#api/_lib/console/types.js";

export type ServiceSummaries = Record<ServiceKey, string | null>;

interface SessionLike {
  status: string;
  created_at?: string;
}

type GoalTargetRow = Pick<
  Tables<"goal_students">,
  "ideal_university" | "ideal_department" | "min_university" | "min_department"
>;

/** 쓴 서비스 키 목록을 서비스마다 true, false 인 맵으로 바꾼다. */
export const serviceFlags = (
  used: readonly ServiceKey[],
): Record<ServiceKey, boolean> => ({
  diagnosis: used.includes("diagnosis"),
  goal: used.includes("goal"),
  growth: used.includes("growth"),
  performance: used.includes("performance"),
  selfeval: used.includes("selfeval"),
  inquiry: used.includes("inquiry"),
});

const INQUIRY_STATUS: Record<string, string> = {
  draft: "작성 전",
  in_progress: "진행 중",
  completed: "완료",
};

const latest = <T extends { created_at?: string }>(rows: T[]): T | undefined =>
  [...rows].sort((a, b) =>
    (b.created_at ?? "").localeCompare(a.created_at ?? ""),
  )[0];

// 제출(completed)과 진행 중(in_progress) 건수. 둘 다 0 이면 요약하지 않는다.
function sessionCounts(rows: SessionLike[]): string | null {
  const done = rows.filter((r) => r.status === "completed").length;
  const going = rows.filter((r) => r.status === "in_progress").length;
  const parts = [
    ...(done > 0 ? [`제출 ${done}건`] : []),
    ...(going > 0 ? [`진행 중 ${going}건`] : []),
  ];
  return parts.length > 0 ? parts.join(", ") : null;
}

function readiness(payload: unknown, diagnosedAt: string): string | null {
  const avg = summarizeReport(payload, diagnosedAt).readinessAvg;
  return avg === null ? null : `학교생활 준비도 ${avg}`;
}

export async function loadServiceSummaries(
  admin: SupabaseClient,
  studentId: string,
): Promise<ServiceSummaries> {
  const mine = <R>(q: ReadBuilder<R>) => q.eq("profile_id", studentId);
  const [reports, goal, growth, performance, selfeval, inquiry] =
    await Promise.all([
      readAll<{ diagnosed_at: string; payload: unknown }>(
        admin,
        "diagnosis_reports",
        "diagnosed_at, payload",
        mine,
        "attempt_id",
      ),
      readAll<GoalTargetRow>(
        admin,
        "goal_students",
        "ideal_university, ideal_department, min_university, min_department",
        mine,
        "profile_id",
      ),
      readAll<{ narrative_theme: string | null; created_at: string }>(
        admin,
        "growth_reports",
        "narrative_theme, created_at",
        mine,
      ),
      readAll<SessionLike>(admin, "performance_sessions", "status", mine),
      readAll<SessionLike>(admin, "selfeval_sessions", "status", mine),
      readAll<SessionLike>(
        admin,
        "inquiry_sessions",
        "status, created_at",
        mine,
      ),
    ]);

  const newestReport = [...reports].sort((a, b) =>
    b.diagnosed_at.localeCompare(a.diagnosed_at),
  )[0];
  const target = goal[0];
  const theme = latest(
    growth.filter((g) => g.narrative_theme),
  )?.narrative_theme;
  const trimmed = (university: string, department: string) =>
    `${university} ${department}`.trim();
  const goalText =
    target &&
    [
      target.ideal_university &&
        `이상 ${trimmed(target.ideal_university, target.ideal_department)}`,
      target.min_university &&
        `최소 ${trimmed(target.min_university, target.min_department)}`,
    ]
      .filter(Boolean)
      .join(", ");
  const newestInquiry = latest(inquiry);

  return {
    diagnosis: newestReport
      ? readiness(newestReport.payload, newestReport.diagnosed_at)
      : null,
    goal: goalText || null,
    growth: theme ? `대주제 "${theme}"` : null,
    performance: sessionCounts(performance),
    selfeval: sessionCounts(selfeval),
    inquiry: newestInquiry
      ? (INQUIRY_STATUS[newestInquiry.status] ?? null)
      : null,
  };
}
