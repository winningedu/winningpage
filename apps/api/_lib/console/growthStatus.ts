// 성장설계 현황(W8 성장설계 탭). 학생마다 가장 최근 리포트의 스토리 대주제와 학년별 스토리 수를 읽는다.
// 키워드는 저장된 곳이 없어 읽지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import { readAll } from "#api/_lib/console/directory.js";

export interface GrowthStatus {
  storyTheme: string | null;
  /** 학년별 스토리(학년별 하위 주제) 수. 학년 순서대로. */
  storiesByGrade: { grade: string; count: number }[];
}

type ReportRow = Pick<
  Tables<"growth_reports">,
  "profile_id" | "updated_at" | "narrative_theme"
> & { grade_subthemes: unknown };

const ID_CHUNK = 100;

function storiesByGrade(value: unknown): GrowthStatus["storiesByGrade"] {
  if (!Array.isArray(value)) return [];
  const counts = new Map<string, number>();
  for (const entry of value) {
    const grade = (entry as { grade?: unknown } | null)?.grade;
    if (typeof grade === "string") {
      counts.set(grade, (counts.get(grade) ?? 0) + 1);
    }
  }
  return [...counts]
    .sort(([a], [b]) => a.localeCompare(b, "ko"))
    .map(([grade, count]) => ({ grade, count }));
}

/** 리포트가 있는 학생만 맵에 담는다. */
export async function loadGrowthStatus(
  admin: SupabaseClient,
  studentIds: string[],
): Promise<Map<string, GrowthStatus>> {
  const latest = new Map<
    string,
    { updatedAt: string; theme: string | null; subthemes: unknown }
  >();
  const chunks: string[][] = [];
  for (let i = 0; i < studentIds.length; i += ID_CHUNK) {
    chunks.push(studentIds.slice(i, i + ID_CHUNK));
  }
  // 묶음마다 학생이 겹치지 않아 함께 읽고, 학생별로 가장 늦은 리포트만 남기는 합치기는 순서와 상관없다.
  const pages = await Promise.all(
    chunks.map((chunk) =>
      readAll<ReportRow>(
        admin,
        "growth_reports",
        "profile_id, updated_at, narrative_theme, grade_subthemes",
        (q) => q.in("profile_id", chunk),
      ),
    ),
  );
  for (const r of pages.flat()) {
    const seen = latest.get(r.profile_id);
    if (!seen || r.updated_at > seen.updatedAt) {
      latest.set(r.profile_id, {
        updatedAt: r.updated_at,
        theme: r.narrative_theme,
        subthemes: r.grade_subthemes,
      });
    }
  }
  return new Map(
    [...latest].map(([id, r]) => [
      id,
      { storyTheme: r.theme, storiesByGrade: storiesByGrade(r.subthemes) },
    ]),
  );
}
