import { useQuery } from "@tanstack/react-query";
import type { SurveySearchKind } from "@winning/shared/growth/survey-search.js";
import { useEffect, useState } from "react";
import {
  SEARCH_DEBOUNCE_MS,
  type SearchOutcome,
  searchDepartments,
  searchOutcome,
  searchUniversities,
} from "@/components/growth/survey/surveySearch";

/** 입력이 멈춘 뒤 300ms 에 검색한다. 이전 요청의 늦은 응답은 버린다. 조회가 실패하면 결과 없음(empty)과 같이 직접 입력으로 안내한다. */
export function useSearchSuggestions(
  query: string,
  kind: SurveySearchKind,
): { results: string[]; outcome: SearchOutcome } {
  const term = query.trim();
  const [settled, setSettled] = useState("");

  useEffect(() => {
    if (term === "") {
      setSettled("");
      return;
    }
    const timer = setTimeout(() => setSettled(term), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [term]);

  const search = useQuery({
    queryKey: ["growth", "survey-search", kind, settled],
    queryFn: ({ signal }) =>
      (kind === "department" ? searchDepartments : searchUniversities)(
        settled,
        signal,
      ),
    enabled: settled !== "",
    retry: false,
  });

  const results = search.data ?? [];
  const loading = term !== "" && (settled !== term || search.isPending);
  return { results, outcome: searchOutcome({ query, loading, results }) };
}
