// 학습진단 설문 셸이 쓰는 서버 호출의 react-query 뮤테이션. 세 함수는 실패를 던지지 않고 결과 유니온으로 돌려주므로(각 파일 머리 주석)
// 뮤테이션은 늘 성공으로 끝나고, 호출부가 결과의 분기(fail-open, 거부, 입력 오류)를 그대로 읽는다.

import { useMutation } from "@tanstack/react-query";
import {
  checkDiagnosisAccess,
  consumeDiagnosisAttempt,
} from "@/lib/diagnosisAccess";
import { submitDiagnosisV3 } from "@/lib/diagnosisSubmitApi";

/** 진입 게이트 판정(POST /api/diagnosis/access). */
export function useCheckDiagnosisAccess() {
  return useMutation({ mutationFn: () => checkDiagnosisAccess() });
}

/** 제출 소진(POST /api/diagnosis/consume). 같은 attemptId 는 서버가 멱등으로 받는다. */
export function useConsumeDiagnosisAttempt() {
  return useMutation({
    mutationFn: (attemptId: string) => consumeDiagnosisAttempt(attemptId),
  });
}

/** 제출(POST /api/diagnosis/submit). */
export function useSubmitDiagnosisV3() {
  return useMutation({
    mutationFn: (input: Parameters<typeof submitDiagnosisV3>[0]) =>
      submitDiagnosisV3(input),
  });
}
