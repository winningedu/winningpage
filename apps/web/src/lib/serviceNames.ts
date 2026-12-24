// 서비스를 보이는 순서와 이름. 코칭 화면과 학생종합현황표가 함께 쓴다.

import type { ServiceKey } from "@winning/shared/console/students.js";

export const SERVICE_NAMES: [ServiceKey, string][] = [
  ["diagnosis", "학습진단"],
  ["goal", "목표관리"],
  ["growth", "성장설계"],
  ["performance", "수행평가"],
  ["selfeval", "자기평가"],
  ["inquiry", "심화탐구"],
];
