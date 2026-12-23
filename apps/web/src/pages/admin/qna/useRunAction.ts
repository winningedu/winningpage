import { QNA_ADMIN_ERROR } from "@winning/shared/qna/admin.js";
import { ApiError } from "@/lib/http/client";
import { type QnaAction, useQnaAction } from "@/pages/admin/qna/api";
import {
  toastError,
  toastSuccess,
  toastWarning,
} from "@/pages/admin/shared/adminToast";

/** 다른 관리자가 먼저 바꿨으면(409) 경고만, 그 밖은 서버 원문 없이 공통 문구. */
export function reportSaveError(error: unknown) {
  if (error instanceof ApiError && error.code === QNA_ADMIN_ERROR.STALE) {
    toastWarning("다른 관리자가 먼저 바꿨어요. 최신 내용을 다시 불러왔어요.");
    return;
  }
  console.error("온라인문의 저장 실패", error);
  toastError("저장하지 못했어요.", "잠시 후 다시 시도해 주세요.");
}

/** 답변 외 동작 하나를 보내고 결과를 토스트로 알린다. 성공하면 true. */
export function useRunAction(id: string) {
  const action = useQnaAction(id);

  async function run(next: QnaAction, done: string): Promise<boolean> {
    if (action.isPending) return false;
    try {
      await action.mutateAsync(next);
    } catch (error) {
      reportSaveError(error);
      return false;
    }
    toastSuccess(done);
    return true;
  }

  return { run, busy: action.isPending };
}
