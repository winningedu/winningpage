import { ApiError } from "@/lib/http/client";
import { toastError } from "@/pages/admin/shared/adminToast";

/** 처리 실패 안내. 서버가 준 안내문(토스 거절 사유 포함)을 설명으로 싣는다. */
export function toastRefundFailure(title: string, error: unknown): void {
  console.error(title, error);
  toastError(title, error instanceof ApiError ? error.detail : undefined);
}
