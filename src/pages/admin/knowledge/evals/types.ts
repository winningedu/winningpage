import type { GoldenCreateInput } from "@winning/shared/knowledge-eval/contract.js";
import type { EvalParamKey } from "@/pages/admin/knowledge/evals/form.js";

export type EvalParams = Record<EvalParamKey, number>;

/** 기대 자료로 고른 지식 항목. 제목은 화면 표시용이고 저장은 id 만 한다. */
export interface ExpectedResource {
  id: string;
  title: string;
}

/** 기대 자료 제목 조회 상태. 불러오는 중과 실패는 "없는 자료"와 구분한다. */
export type TitlesStatus = "loading" | "error" | "ready";

/** id 로 불러온 기대 자료 제목과 그 조회 상태. 제목이 비면 "" 다. */
export interface ResourceTitles {
  titles: Record<string, string>;
  status: TitlesStatus;
}

/** 기준 문제집 추가 본문(서버 계약 goldenCreateBody 의 입력). */
export type GoldenRowInput = GoldenCreateInput;
