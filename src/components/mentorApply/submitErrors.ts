// 멘토 지원서 제출 3단계(업로드 주소 발급, Storage 업로드, 제출) 중 어디서 왜 실패했는지 폼이 읽는 모양.
// 서버 실패는 problem 이다. code 가 reason, detail 이 화면 문구, 확장 멤버 field 와 retry_after 가 항목과 대기 시간이다.

import { ApiError } from "@/lib/http/client";
import { mentorApplyProblemExtraSchema } from "../../../shared/apply/mentor-apply.js";

interface SubmitStepResult {
  detail?: string | undefined;
  reason?: string | undefined;
  field?: string | undefined;
  retry_after?: number | undefined;
}

// handleSubmit catch 블록이 stage 에 따라 다른 필드와 문구로 매핑한다.
export class SubmitStepError extends Error {
  stage: "upload" | "submit";
  result: SubmitStepResult | null;

  constructor(stage: "upload" | "submit", result?: SubmitStepResult | null) {
    super(result?.detail || `mentor-apply ${stage} step failed`);
    this.stage = stage;
    this.result = result ?? null;
  }
}

/**
 * 서버가 응답한 실패(ApiError, status 있음)는 SubmitStepError 로 바꾼다. problem 이 아닌 응답은 result 가 null 이다.
 * 응답이 없던 실패(네트워크, 시간 초과)와 그 밖의 오류는 그대로 돌려줘 폼의 일반 실패 문구로 간다.
 */
export function toStepError(
  stage: "upload" | "submit",
  error: unknown,
): unknown {
  if (!(error instanceof ApiError) || error.status === null) return error;
  if (!error.problem) return new SubmitStepError(stage, null);

  const extra = mentorApplyProblemExtraSchema.safeParse(error.problem);
  return new SubmitStepError(stage, {
    reason: error.code,
    detail: error.detail,
    ...(extra.success && extra.data.field !== undefined
      ? { field: extra.data.field }
      : {}),
    ...(extra.success && extra.data.retry_after !== undefined
      ? { retry_after: extra.data.retry_after }
      : {}),
  });
}
