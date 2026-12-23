// W9a 서비스 상세 창의 리포트 목록. 줄마다 id 와 어떤 리포트가 있는지를 담아 화면이 줄 옆 '리포트 보기' 버튼을 정한다.
// 수행평가는 기존 목록 줄에 붙일 리포트 유무만 읽는다. 목록 줄 자체는 serviceDetail 이 만든다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import { ymdIn } from "@winning/core/time/day.js";
import { readAll } from "#api/_lib/console/directory.js";
import type { ServiceKey } from "#api/_lib/console/types.js";
import {
  listCompletedSessions,
  loadReportsByIds,
  loadTopicsByIds,
} from "#api/_lib/inquiry/db.js";
import { toReportsListItem } from "#api/_lib/inquiry/views.js";

export interface ReportListItem {
  id: string;
  /** 표에 그릴 칸. 수행평가는 serviceDetail 이 만들어 비어 있다. */
  cells: string[];
  /** 설계 리포트가 있는 서비스(수행평가, 심화탐구)에만 있다. */
  design?: boolean;
  result: boolean;
}

/** 수행평가 세션마다 설계 리포트와 평가 리포트가 있는지. */
async function performanceRows(
  admin: SupabaseClient,
  studentId: string,
): Promise<ReportListItem[]> {
  const sessions = await readAll<Pick<Tables<"performance_sessions">, "id">>(
    admin,
    "performance_sessions",
    "id",
    (q) => q.eq("profile_id", studentId),
  );
  const ids = sessions.map((s) => s.id);
  if (ids.length === 0) return [];
  const reports = await readAll<
    Pick<Tables<"performance_reports">, "session_id" | "report_type">
  >(admin, "performance_reports", "session_id, report_type", (q) =>
    q.in("session_id", ids).in("report_type", ["design", "evaluation"]),
  );
  const has = (id: string, type: string) =>
    reports.some((r) => r.session_id === id && r.report_type === type);
  return ids.map((id) => ({
    id,
    cells: [],
    design: has(id, "design"),
    result: has(id, "evaluation"),
  }));
}

/** 심화탐구: 학생 보관함이 싣는 완료 세션(주제와 평가 리포트가 있는 것)과 같은 줄이다. */
async function inquiryRows(
  admin: SupabaseClient,
  studentId: string,
): Promise<ReportListItem[]> {
  const completed = await listCompletedSessions(admin, studentId);
  const topicIds = completed.flatMap((r) =>
    r.selected_topic_id ? [r.selected_topic_id] : [],
  );
  const evaluationIds = completed.flatMap((r) =>
    r.latest_evaluation_id ? [r.latest_evaluation_id] : [],
  );
  const [topics, evaluations] = await Promise.all([
    loadTopicsByIds(admin, studentId, topicIds),
    loadReportsByIds(admin, studentId, evaluationIds),
  ]);
  return completed.flatMap((row) => {
    const item = toReportsListItem(
      row,
      topics.find((t) => t.id === row.selected_topic_id) ?? null,
      evaluations.find((e) => e.id === row.latest_evaluation_id) ?? null,
    );
    if (!item) return [];
    return [
      {
        id: row.id,
        cells: [
          item.subject ?? "",
          item.topicTitle,
          item.score !== null ? `${Math.round(item.score)}점` : "",
        ],
        design: row.design_report_id !== null,
        result: true,
      },
    ];
  });
}

/** 성장설계: 학생 보관함이 싣는 완료 회차. 발행일은 보는 사람 시간대의 날짜다. */
async function growthRows(
  admin: SupabaseClient,
  studentId: string,
  zone: string,
): Promise<ReportListItem[]> {
  const rounds = await readAll<
    Pick<
      Tables<"growth_reports">,
      "id" | "narrative_theme" | "issued_at" | "last_activity_at"
    >
  >(
    admin,
    "growth_reports",
    "id, narrative_theme, issued_at, last_activity_at",
    (q) => q.eq("profile_id", studentId).eq("status", "completed"),
  );
  return [...rounds]
    .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))
    .map((r) => ({
      id: r.id,
      cells: [
        r.narrative_theme ?? "",
        r.issued_at ? ymdIn(r.issued_at, zone) : "",
      ],
      result: true,
    }));
}

/** 자기평가: 리포트 화면이 준비된(ready) 세션. 최근에 고친 순서다. */
async function selfevalRows(
  admin: SupabaseClient,
  studentId: string,
): Promise<ReportListItem[]> {
  const sessions = await readAll<
    Pick<
      Tables<"selfeval_sessions">,
      | "id"
      | "academic_year"
      | "semester"
      | "subject"
      | "activity_name"
      | "last_activity_at"
    >
  >(
    admin,
    "selfeval_sessions",
    "id, academic_year, semester, subject, activity_name, last_activity_at",
    (q) => q.eq("profile_id", studentId),
  );
  if (sessions.length === 0) return [];
  const views = await readAll<
    Pick<Tables<"selfeval_report_views">, "session_id">
  >(
    admin,
    "selfeval_report_views",
    "session_id",
    (q) =>
      q
        .in(
          "session_id",
          sessions.map((s) => s.id),
        )
        .eq("status", "ready"),
    "session_id",
  );
  const ready = new Set(views.map((v) => v.session_id));
  return sessions
    .filter((s) => ready.has(s.id))
    .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))
    .map((s) => ({
      id: s.id,
      cells: [
        s.academic_year !== null && s.semester !== null
          ? `${s.academic_year}년 ${s.semester}학기`
          : "",
        s.subject ?? "",
        s.activity_name ?? "",
      ],
      result: true,
    }));
}

export async function loadReportRows(
  admin: SupabaseClient,
  service: ServiceKey,
  studentId: string,
  /** 보는 사람의 시간대. 날짜 칸을 이 시간대의 달력 날짜로 쓴다. */
  zone: string,
): Promise<ReportListItem[]> {
  switch (service) {
    case "performance":
      return performanceRows(admin, studentId);
    case "inquiry":
      return inquiryRows(admin, studentId);
    case "growth":
      return growthRows(admin, studentId, zone);
    case "selfeval":
      return selfevalRows(admin, studentId);
    default:
      return [];
  }
}
