// 둘 이상의 파일이 쓰는 타입.

import type { Period } from "./roster.js";

export type Print = (line: string) => void;

export interface RunInput {
  roster: string;
  tenant: string;
  year: string;
  period: Period;
}
