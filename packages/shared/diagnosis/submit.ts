// 학습진단 v3 제출 계약. POST /api/diagnosis/submit 의 요청, 응답 스키마와 problem code, 한도.
// 서버가 답안을 검증하고 채점해 리포트를 저장한다. 같은 attemptId 로 다시 보내면 저장된 리포트를 그대로 돌려준다.
// payload 는 엔진이 만든 리포트(저장된 jsonb)라 여기서는 열어 두고, 브라우저가 엔진 타입으로 좁힌다.
// INVALID_ANSWERS 의 errors 는 problem 표준 모양이다: path 는 문항 id(q3Target, unknown 포함), message 는 사유 토큰이다.

import { z } from "zod";

export const DIAGNOSIS_SUBMIT_CODE = {
  INVALID_BODY: "INVALID_BODY",
  INVALID_ANSWERS: "INVALID_ANSWERS",
  FORBIDDEN: "FORBIDDEN",
  ATTEMPT_NOT_COUNTED: "ATTEMPT_NOT_COUNTED",
  ATTEMPT_NOT_FOUND: "ATTEMPT_NOT_FOUND",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
} as const;

/** 답안 본문 한도(바이트). 스냅샷과 payload 를 저장하는 report.ts 와 같은 한도다. */
export const DIAGNOSIS_MAX_ANSWERS_BYTES = 512 * 1024;

export const diagnosisSubmitBody = z.object({
  attemptId: z.string().optional(),
  answers: z.unknown(),
});

export const diagnosisAnswerReason = z.enum([
  "missing",
  "invalid",
  "hidden",
  "too_many",
]);

export const diagnosisSubmitResponse = z.looseObject({
  schemaVersion: z.string(),
  payload: z.unknown(),
});
