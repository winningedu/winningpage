// 학생 조사의 학과, 대학 검색.
// 검색은 서버 라우트(GET /api/growth/survey-search)가 입시 결과 색인 뷰에서 한다.
// 순수 함수(결과 분기, 선택 규칙)와 그 호출을 한 파일에 둔다.

import {
  type SurveySearchKind,
  surveySearchResponse,
} from "@winning/shared/growth/survey-search.js";
import { UNIVERSITY_MAX } from "@/components/growth/survey/surveyState";
import type { SurveyPick } from "@/lib/growth/api";
import { api } from "@/lib/http/client";

export type SearchOutcome = "idle" | "loading" | "results" | "empty";

export const SEARCH_DEBOUNCE_MS = 300;
/** 검색 상태를 화면 분기로 줄인다. empty 는 "직접 입력" 분기다(No.31, 시안 645:2057). */
export function searchOutcome({
  query,
  loading,
  results,
}: {
  query: string;
  loading: boolean;
  results: readonly string[];
}): SearchOutcome {
  if (query.trim() === "") return "idle";
  if (loading) return "loading";
  return results.length > 0 ? "results" : "empty";
}

/** 세 번째 대학을 고르면 가장 먼저 고른 대학이 빠진다(No.30). 같은 이름은 무시한다. */
export function pushUniversity(
  list: readonly SurveyPick[],
  item: SurveyPick,
): SurveyPick[] {
  if (list.some((u) => u.name === item.name)) return [...list];
  const kept =
    list.length >= UNIVERSITY_MAX
      ? list.slice(list.length - UNIVERSITY_MAX + 1)
      : list;
  return [...kept, item];
}

export function toggleOption(
  list: readonly string[],
  option: string,
): string[] {
  return list.includes(option)
    ? list.filter((v) => v !== option)
    : [...list, option];
}

async function searchSurvey(
  kind: SurveySearchKind,
  term: string,
  signal: AbortSignal | undefined,
): Promise<string[]> {
  if (term === "") return [];
  const { items } = await api
    .get("growth/survey-search", { searchParams: { kind, term }, signal })
    .json(surveySearchResponse);
  return items;
}

export const searchDepartments = (term: string, signal?: AbortSignal) =>
  searchSurvey("department", term.trim(), signal);
/** DB 대학명은 "고려대" 같은 축약형이라 "고려대학교" 입력도 서버가 정규화해서 찾는다. */
export const searchUniversities = (term: string, signal?: AbortSignal) =>
  searchSurvey("university", term.trim(), signal);
