// 프리미엄 리포트의 표지와 파일 이름에 쓰는 값. 서비스마다 학생 화면이 읽는 곳과 같은 곳에서 읽고 없으면 null 이다.
// 부르는 쪽이 그 사람이 볼 수 있는 리포트인지 먼저 본다.

import type { Tables } from "@winning/core/db/database.types.js";
import { isRecord } from "@winning/shared/common/isRecord.js";
import type { PremiumReportViewService } from "@winning/shared/premium/reportView.js";
import { mustRead } from "#api/_lib/db/must.js";
import type { Db } from "#api/_lib/types.js";

async function readStudentGrade(db: Db, studentId: string) {
  const row = await mustRead<Pick<Tables<"student_profiles">, "grade"> | null>(
    db
      .from("student_profiles")
      .select("grade")
      .eq("profile_id", studentId)
      .maybeSingle(),
    "premium report student grade",
  );
  return row?.grade ?? null;
}

async function growthCover(db: Db, studentId: string, id: string) {
  const [gradeLabel, report] = await Promise.all([
    readStudentGrade(db, studentId),
    mustRead<Pick<Tables<"growth_reports">, "issued_at"> | null>(
      db
        .from("growth_reports")
        .select("issued_at")
        .eq("id", id)
        .eq("profile_id", studentId)
        .maybeSingle(),
      "premium report growth cover",
    ),
  ]);
  return { gradeLabel, issuedAt: report?.issued_at ?? null };
}

async function performanceCover(db: Db, studentId: string, id: string) {
  const [session, reports] = await Promise.all([
    mustRead<Pick<
      Tables<"performance_sessions">,
      "grade_label" | "selected_topic_id"
    > | null>(
      db
        .from("performance_sessions")
        .select("grade_label, selected_topic_id")
        .eq("id", id)
        .eq("profile_id", studentId)
        .maybeSingle(),
      "premium report performance cover",
    ),
    mustRead<
      Pick<Tables<"performance_reports">, "report_type" | "updated_at">[]
    >(
      db
        .from("performance_reports")
        .select("report_type, updated_at")
        .eq("session_id", id),
      "premium report performance saved at",
    ),
  ]);
  const topic = session?.selected_topic_id
    ? await mustRead<Pick<Tables<"performance_topics">, "title"> | null>(
        db
          .from("performance_topics")
          .select("title")
          .eq("id", session.selected_topic_id)
          .eq("session_id", id)
          .maybeSingle(),
        "premium report performance topic",
      )
    : null;
  const savedAt = (type: string) =>
    reports.find((r) => r.report_type === type)?.updated_at ?? null;
  return {
    gradeLabel: session?.grade_label ?? null,
    topicTitle: topic?.title ?? null,
    designSavedAt: savedAt("design"),
    finalSavedAt: savedAt("final_submission"),
  };
}

async function inquiryCover(db: Db, studentId: string, id: string) {
  const session = await mustRead<Pick<
    Tables<"inquiry_sessions">,
    "grade_label" | "selected_topic_id" | "completed_at"
  > | null>(
    db
      .from("inquiry_sessions")
      .select("grade_label, selected_topic_id, completed_at")
      .eq("id", id)
      .eq("profile_id", studentId)
      .maybeSingle(),
    "premium report inquiry cover",
  );
  const topic = session?.selected_topic_id
    ? await mustRead<Pick<Tables<"inquiry_topics">, "detail"> | null>(
        db
          .from("inquiry_topics")
          .select("detail")
          .eq("id", session.selected_topic_id)
          .eq("profile_id", studentId)
          .maybeSingle(),
        "premium report inquiry topic",
      )
    : null;
  const title = isRecord(topic?.detail) ? topic.detail.title : null;
  return {
    gradeLabel: session?.grade_label ?? null,
    topicTitle: typeof title === "string" ? title : null,
    completedAt: session?.completed_at ?? null,
  };
}

async function selfevalCover(db: Db, studentId: string, id: string) {
  const session = await mustRead<Pick<
    Tables<"selfeval_sessions">,
    "subject" | "activity_name" | "area"
  > | null>(
    db
      .from("selfeval_sessions")
      .select("subject, activity_name, area")
      .eq("id", id)
      .eq("profile_id", studentId)
      .maybeSingle(),
    "premium report selfeval cover",
  );
  return {
    subject: session?.subject ?? null,
    activityName: session?.activity_name ?? null,
    area: session?.area ?? null,
  };
}

const COVERS = {
  growth: growthCover,
  performance: performanceCover,
  inquiry: inquiryCover,
  selfeval: selfevalCover,
};

export function loadReportCover(
  db: Db,
  service: PremiumReportViewService,
  studentId: string,
  id: string,
) {
  return COVERS[service](db, studentId, id);
}
