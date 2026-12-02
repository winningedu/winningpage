import type { ApiError } from "@/lib/http/client";

// 검증 실패(400)는 사유를 errors 에 담아 오므로 첫 문구를 우선한다.
export function loginFailureMessage(error: ApiError) {
  return error.problem?.errors?.[0]?.message ?? error.detail;
}
