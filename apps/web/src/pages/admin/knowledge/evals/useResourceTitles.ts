import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  evalKeys,
  fetchResourceTitles,
} from "@/pages/admin/knowledge/evals/api";
import type {
  ResourceTitles,
  TitlesStatus,
} from "@/pages/admin/knowledge/evals/types";

const NO_TITLES: Record<string, string> = {};

// 기대 자료 id 의 제목을 모아 불러온다. ids 문자열이 바뀔 때만 다시 부른다.
// 새 ids 를 불러오는 동안 이전 결과(placeholder)는 아직 이 ids 의 답이 아니므로
// 불러오는 중으로 알린다. 실패는 error 로 알려 화면이 "없는 자료"와 구분하게 한다.
export default function useResourceTitles(ids: string[]): ResourceTitles {
  const key = [...new Set(ids)].sort().join(",");
  const { data, isError, isPending, isPlaceholderData } = useQuery({
    queryKey: evalKeys.titles(key),
    queryFn: ({ signal }) => fetchResourceTitles(key.split(","), signal),
    enabled: key !== "",
    placeholderData: keepPreviousData,
  });
  const status: TitlesStatus = isError
    ? "error"
    : isPending || isPlaceholderData
      ? "loading"
      : "ready";
  return { titles: data ?? NO_TITLES, status };
}
