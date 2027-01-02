// 둘 이상의 파일이 쓰는 타입.

import type { Period } from "./roster.js";

export type Print = (line: string) => void;

export interface RunInput {
  roster: string;
  tenant: string;
  year: string;
  period: Period;
  /** 학부모가 둘 적힌 줄은 학부모2를 학부모로 쓴다. */
  secondParent: boolean;
  /** --confirm 에 준 그대로. 없으면 빈 글자. */
  confirm: string;
}
