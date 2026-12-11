// 리포트 생성 단계의 상수. 타입은 types.ts 에 있다.

import type { StepNumber } from "#api/_lib/growth/report/types.js";

export const STEP_NUMBERS: readonly StepNumber[] = [1, 2, 3, 4, 5, 6, 7, 8];

/** 진행 표시 라벨(No.75). 8은 화면 라벨 그대로 둔다. */
export const STEP_LABELS: Record<StepNumber, string> = {
  1: "활동 읽기",
  2: "학년, 과목, 영역별 분류",
  3: "반복 주제와 흐름 찾기",
  4: "학생 조사 응답 대조",
  5: "방향 일관성 계산",
  6: "위닝 A부터 E 5축 진단",
  7: "학년별 방향 설계",
  8: "리포트 확정",
};

/** 선점이 신선하다고 보는 시간. 함수 maxDuration(60초) 보다 길게 잡는다. */
export const CLAIM_STALE_SECONDS = 120;

/** 단계 하나의 전체 시간 예산(ms). 수집 extract 와 같은 50초. */
export const STEP_BUDGET_MS = 50_000;
