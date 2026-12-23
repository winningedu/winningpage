// 코칭 화면이 서비스 이름을 보이는 순서와 이름. 서비스 카드 목록과 리포트 보기 머리글이 함께 쓴다.

import type { ServiceKey } from "@/pages/console/coaching/types";

export const SERVICE_NAMES: [ServiceKey, string][] = [
  ["diagnosis", "학습진단"],
  ["goal", "목표관리"],
  ["growth", "성장설계"],
  ["performance", "수행평가"],
  ["selfeval", "자기평가"],
  ["inquiry", "심화탐구"],
];
