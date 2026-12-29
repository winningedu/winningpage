// MY서비스가 그 사람에게 보여 주는 리포트. 완료한 것과, 설계 리포트만 저장된 것이다. 목록(my-services)과 리포트 열기(report)가 같은 판정을 쓴다.

import { readAll } from "#api/_lib/console/directory.js";
import { filterParentVisible } from "#api/_lib/premium/parentView.js";
import { loadCompletedReports } from "#api/_lib/premium/serviceProgress.js";
import type { Db } from "#api/_lib/types.js";

/** 수행평가의 설계만 있는 세션. archived 는 사용자가 치운 세션이라 넣지 않는다. */
async function loadPerformanceDesigns(db: Db, studentId: string) {
  const sessions = await readAll<{ id: string; created_at: string }>(
    db,
    "performance_sessions",
    "id, created_at",
    (q) => q.eq("profile_id", studentId).in("status", ["draft", "in_progress"]),
  );
  // 리포트에는 학생 칸이 없어 이 학생의 세션 id 로 거른다.
  const saved = await readAll<{ session_id: string; updated_at: string }>(
    db,
    "performance_reports",
    "session_id, updated_at",
    (q) =>
      q.eq("report_type", "design").in(
        "session_id",
        sessions.map((session) => session.id),
      ),
    "session_id",
  );
  return sessions.flatMap((session) => {
    const design = saved.find((row) => row.session_id === session.id);
    return design
      ? [
          {
            service: "performance" as const,
            id: session.id,
            createdAt: session.created_at,
            completedAt: design.updated_at,
          },
        ]
      : [];
  });
}

/** 심화탐구의 설계만 있는 세션. 90일 만료로 archived 가 되어도 받은 설계는 남긴다. */
async function loadInquiryDesigns(db: Db, studentId: string) {
  const sessions = await readAll<{
    id: string;
    created_at: string;
    design_report_id: string;
  }>(db, "inquiry_sessions", "id, created_at, design_report_id", (q) =>
    q
      .eq("profile_id", studentId)
      .in("status", ["draft", "in_progress", "archived"])
      .not("design_report_id", "is", null),
  );
  const saved = await readAll<{ id: string; created_at: string }>(
    db,
    "inquiry_reports",
    "id, created_at",
    (q) =>
      q.eq("profile_id", studentId).in(
        "id",
        sessions.map((session) => session.design_report_id),
      ),
  );
  return sessions.flatMap((session) => {
    const design = saved.find((row) => row.id === session.design_report_id);
    return design
      ? [
          {
            service: "inquiry" as const,
            id: session.id,
            createdAt: session.created_at,
            completedAt: design.created_at,
          },
        ]
      : [];
  });
}

async function loadReports(db: Db, studentId: string) {
  const [completed, performance, inquiry] = await Promise.all([
    loadCompletedReports(db, studentId),
    loadPerformanceDesigns(db, studentId),
    loadInquiryDesigns(db, studentId),
  ]);
  return [
    ...completed.map((report) => ({ ...report, stage: "result" as const })),
    ...[...performance, ...inquiry].map((report) => ({
      ...report,
      stage: "design" as const,
    })),
  ].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
}

/** 최신순. parentId 가 있으면 학부모가 볼 수 있는 기간의 것만이다. 지금의 열람 동의는 부르는 쪽이 먼저 본다. */
export async function loadViewableReports(
  db: Db,
  studentId: string,
  parentId: string | null,
) {
  const reports = await loadReports(db, studentId);
  if (!parentId) return reports;
  const now = new Date().toISOString();
  return filterParentVisible(db, parentId, studentId, reports, (r) => {
    // 자기평가 본문은 세션 기간 밖의 활동, 진단, 목표 대학까지 모아 만들어 처음부터의 열람이 필요하다.
    if (r.service === "selfeval") {
      return { from: new Date(0).toISOString(), to: now };
    }
    // 완료 시각(앱 시계)이 생성 시각(DB 시계)보다 이를 수 있어 앞뒤를 맞춘다.
    const [from, to] =
      Date.parse(r.createdAt) <= Date.parse(r.completedAt)
        ? [r.createdAt, r.completedAt]
        : [r.completedAt, r.createdAt];
    return { from, to };
  });
}
