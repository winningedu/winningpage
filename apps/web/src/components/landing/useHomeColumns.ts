import { useMemo } from "react";
import {
  pickHomeColumns,
  toHomeColumnBox,
} from "@/components/landing/homeColumns";
import { useColumns } from "@/lib/board/hooks";
import { useQueryErrorLog } from "@/lib/site/hooks";

/**
 * 홈 칼럼 박스 조회. 칼럼 페이지는 실패를 빈 목록으로 그려 '글 없음'과 구분되지 않으므로,
 * 홈은 영역별 오류 안내(W1 error)를 위해 같은 조회의 오류를 보고 status를 돌려준다.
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
