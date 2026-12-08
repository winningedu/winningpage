// W9a 서비스 상세 창의 리포트 목록. 줄마다 id 와 어떤 리포트가 있는지를 담아 화면이 줄 옆 '리포트 보기' 버튼을 정한다.
// 수행평가는 기존 목록 줄에 붙일 리포트 유무만 읽는다. 목록 줄 자체는 serviceDetail 이 만든다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "../../../src/types/database.types.js";
import {
  listCompletedSessions,
  loadReportsByIds,
  loadTopicsByIds,
} from "../inquiry/db.js";
import { toReportsListItem } from "../inquiry/views.js";
import { readAll } from "./directory.js";
import type { ServiceKey } from "./types.js";

export interface ReportRow {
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
): Promise<ReportRow[]> {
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
): Promise<ReportRow[]> {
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

export async function loadReportRows(
  admin: SupabaseClient,
  service: ServiceKey,
  studentId: string,
): Promise<ReportRow[]> {
  switch (service) {
    case "performance":
      return performanceRows(admin, studentId);
    case "inquiry":
      return inquiryRows(admin, studentId);
    default:
      return [];
  }
}
