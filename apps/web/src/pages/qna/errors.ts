// 게시판 요청 실패를 화면 문구로 바꾼다(결정 21 오류 안내). 코드는 packages/shared/qna 의 problem code 다.

import { STUDENT_RECORD_NAME_MESSAGE } from "@winning/shared/common/studentRecord.js";
import { QNA_ERROR } from "@winning/shared/qna/posts.js";
import { QNA_UPLOAD_ERROR } from "@winning/shared/qna/uploads.js";
import { ApiError } from "@/lib/http/client";

/** 답변 뒤이거나 상태가 바뀐 글(409 qna_post_locked)과 글 보기의 안내. */
export const LOCKED_TEXT =
  "답변이 등록된 글은 수정하거나 삭제할 수 없어요. 더 궁금한 점은 새 글로 남겨 주세요.";

/** 관리자가 개인정보를 가린 글(결정 29, 409 qna_post_redacted)의 안내. */
export const REDACTED_TEXT = "관리자가 개인정보를 가린 글은 수정할 수 없어요.";

const MESSAGES: Record<string, string> = {
  [QNA_ERROR.BOARD_CLOSED]: "지금은 문의를 남길 수 없어요.",
  [QNA_ERROR.PROFILE_NAME_MISSING]:
    "계정에 이름이 없어 문의를 남길 수 없어요. 카카오톡 문의하기를 이용해 주세요.",
  [QNA_ERROR.POST_RATE_LIMITED]:
    "1시간에 5개까지 남길 수 있어요. 잠시 뒤 다시 남겨 주세요.",
  [QNA_ERROR.ATTACHMENT_INVALID]:
    "첨부 파일을 다시 확인해 주세요. 빼고 다시 올리면 돼요.",
  [QNA_ERROR.ATTACHMENT_LIMIT]:
    "첨부 파일은 5개까지, 합계 30MB까지 올릴 수 있어요.",
  [QNA_ERROR.POST_LOCKED]: LOCKED_TEXT,
  [QNA_ERROR.POST_REDACTED]: REDACTED_TEXT,
  [QNA_UPLOAD_ERROR.FILE_TYPE]: "jpg, png, pdf 파일만 올릴 수 있어요.",
  [QNA_UPLOAD_ERROR.FILE_TOO_LARGE]: "파일 하나는 30MB까지 올릴 수 있어요.",
  [QNA_UPLOAD_ERROR.UPLOAD_RATE_LIMITED]:
    "파일을 너무 많이 올렸어요. 1시간 뒤 다시 올려 주세요.",
  [QNA_UPLOAD_ERROR.FILE_CONTENT]:
    "파일 내용이 jpg, png, pdf 형식이 아니에요. 다른 파일을 올려 주세요.",
  [QNA_UPLOAD_ERROR.FILE_MISSING]:
    "올린 파일을 찾지 못했어요. 빼고 다시 올려 주세요.",
  [QNA_UPLOAD_ERROR.FILE_CHECK_UNAVAILABLE]:
    "파일을 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요.",
  [QNA_UPLOAD_ERROR.RECORD_BOOK]: STUDENT_RECORD_NAME_MESSAGE,
};

/** 제출 실패 문구. 401 은 화면이 입력을 저장하고 로그인으로 보내므로 문구가 없다. */
export function submitErrorMessage(error: unknown): string | null {
  if (!error) return null;
  if (error instanceof ApiError && error.status === 401) return null;
  return qnaErrorMessage(error);
}

/** 화면이 먼저 거른 코드(업로드 신고값 검사, 첨부 한도)의 문구. */
export function qnaCodeMessage(code: string): string {
  return (
    MESSAGES[code] ?? "요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요."
  );
}

/** 서버가 내용을 거절하며 이미 지운 첨부의 id. 그 첨부는 버리는 요청 없이 목록에서만 뺀다. */
export function rejectedUploadId(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code !== QNA_UPLOAD_ERROR.FILE_CONTENT) return null;
  const id = error.problem?.attachmentId;
  return typeof id === "string" ? id : null;
}

export function qnaErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return MESSAGES[error.code] ?? error.detail;
  return "요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
}
