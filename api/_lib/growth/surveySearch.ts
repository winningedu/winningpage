// 학생 조사의 학과, 대학 검색(GET /api/growth/survey-search). 검색 소스는 입시 결과 색인 뷰다.
// 색인 뷰가 (대학, 학과) 단위로 이미 distinct 라서 원본 테이블보다 적은 행으로 충분하다.
// 서로 다른 대학의 같은 학과명이 겹칠 수 있어 buildSearchRows 로 한 번 더 걷는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeUniversityKey } from "#api/_lib/growth/report/admissionCut.js";
import type { SurveySearchKind } from "#shared/growth/survey-search.js";

interface SearchSource {
  view:
    | "admission_result_department_index"
    | "admission_result_university_index";
  column: "department_name" | "university_name";
  /** ilike 로 거르는 열. 생략하면 표시 열(column)로 거른다. */
  filterColumn?: "department_name" | "university_name" | "university_key";
}

// 같은 학과가 연도, 전형마다 여러 행이라 distinct 후 목록 길이를 넉넉히 확보하려면 행을 더 읽어야 한다.
const SEARCH_ROW_LIMIT = 400;
const SEARCH_RESULT_MAX = 12;

const DEPARTMENT_SOURCE: SearchSource = {
  view: "admission_result_department_index",
  column: "department_name",
};
const UNIVERSITY_SOURCE: SearchSource = {
  view: "admission_result_university_index",
  column: "university_name",
  // 입력은 정규화 키 형태라 이름이 아니라 같은 정규화를 거친 university_key 로 거른다.
  filterColumn: "university_key",
};

/** 행 배열에서 빈 값과 중복을 걷는다(등장 순서 유지). */
export function buildSearchRows(
  rows: readonly { name: string | null }[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    const name = (row.name ?? "").trim();
    if (name === "" || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

export function escapeIlike(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * 이름 검색. 대학은 DB 가 "고려대" 같은 축약형이라 "고려대학교" 입력도 정규화해서 찾는다.
 * 정규화하고 나서 비면 DB 를 읽지 않고 빈 목록이다. 조회 오류는 던진다.
 */
export async function searchSurveyNames(
  db: SupabaseClient,
  kind: SurveySearchKind,
  term: string,
): Promise<string[]> {
  const {
    view,
    column,
    filterColumn = column,
  } = kind === "university" ? UNIVERSITY_SOURCE : DEPARTMENT_SOURCE;
  const key =
    kind === "university" ? normalizeUniversityKey(term) : term.trim();
  if (key === "") return [];
  const { data, error } = await db
    .from(view)
    .select(column)
    .ilike(filterColumn, `%${escapeIlike(key)}%`)
    .order(column, { ascending: true })
    .limit(SEARCH_ROW_LIMIT);
  if (error) throw new Error(`${view} 검색 실패: ${error.message}`);
  const rows = (data as unknown as Record<string, string | null>[]).map(
    (row) => ({ name: row[column] ?? null }),
  );
  return buildSearchRows(rows).slice(0, SEARCH_RESULT_MAX);
}
