import { useMemo } from "react";
import { useColumns } from "@/lib/board/hooks";
import { useQueryErrorLog } from "@/lib/site/hooks";
import { pickHomeColumns, toHomeColumnBox } from "./homeColumns";

/**
 * 홈 칼럼 박스 조회. columnData.fetchActiveColumns는 실패를 빈 배열로 삼켜 '글 없음'과 구분되지 않으므로,
 * 홈은 영역별 오류 안내(W1 error)를 위해 같은 조회를 직접 하고 status를 돌려준다.
 */
export function useHomeColumns() {
  const { data, error } = useColumns();

  useQueryErrorLog(error, "홈 칼럼 조회 오류:");

  return useMemo(() => {
    if (error) return { status: "error" as const, boxes: [] };
    if (!data) return { status: "loading" as const, boxes: [] };
    return {
      status: "ready" as const,
      boxes: pickHomeColumns(data.items).map(toHomeColumnBox),
    };
  }, [data, error]);
}
