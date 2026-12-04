// 작성자가 글에 할 수 있는 일(결정 14, 29). 글 보기 버튼과 수정 화면 진입이 같은 판정을 쓴다.
// 답변 전이고 상태가 답변대기(도입은 접수)일 때만 고친다. 관리자가 가린 글은 삭제만 된다.

import type { QnaPostDetail } from "../../../shared/qna/posts.js";

export type OwnerAction = "edit" | "deleteOnly" | "locked";

const OPEN_STATUSES: readonly string[] = ["waiting", "received"];

export function ownerAction(post: QnaPostDetail): OwnerAction {
  if (post.answer !== null || !OPEN_STATUSES.includes(post.status))
    return "locked";
  return post.own?.redacted ? "deleteOnly" : "edit";
}
