import type { GoldenCreateInput } from "../../../../../shared/knowledge-eval/contract.js";
import type { EvalParamKey } from "./form.js";

export type EvalParams = Record<EvalParamKey, number>;

/** 기대 자료로 고른 지식 항목. 제목은 화면 표시용이고 저장은 id 만 한다. */
export interface ExpectedResource {
  id: string;
  title: string;
}

/** 기준 문제집 추가 본문(서버 계약 goldenCreateBody 의 입력). */
export type GoldenRowInput = GoldenCreateInput;
