// 온라인문의 보기 규칙(결정 33, 34, 7). 잠긴 글 = 비밀글 또는 미게시 글. 남의 잠긴 글은 상세, 첨부가 404 다.
// 목록에서는 비밀글도 실제 제목과 자물쇠를 보이고, 미게시 글은 작성자 본인에게만 내려간다(라우트가 거른다).
// 응답으로 나가는 모양은 이 파일이 만든다. author_id, 관리자 칸, 가리기 전 원문은 여기서 골라 담지 않으므로 응답에 실리지 않는다.

import type { QnaPostDetail, QnaPostList } from "@winning/shared/qna/posts.js";
import { maskName } from "#api/_lib/console/maskName.js";
import type { QnaAttachment, QnaPost } from "#api/_lib/qna/types.js";

export const QNA_POST_COLUMNS =
  "id, number, kind, title, body, is_secret, author_id, author_name, author_org, status, created_at, answer_body, answered_at, hidden_at, redacted_at, org_name, org_type, contact_name, expected_users";

/** 한 글자 이름은 "*" 하나로 가린다(maskName 은 한 글자를 그대로 둔다). */
export function maskQnaName(name: string): string {
  return Array.from(name).length < 2 ? "*" : maskName(name);
}

export function isLocked(row: Pick<QnaPost, "is_secret" | "hidden_at">) {
  return row.is_secret || row.hidden_at !== null;
}

export function isMine(row: Pick<QnaPost, "author_id">, uid: string | null) {
  return uid !== null && row.author_id === uid;
}

export function toListItem(
  row: QnaPost,
  uid: string | null,
): QnaPostList["items"][number] {
  const mine = isMine(row, uid);
  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    title: row.title,
    locked: row.is_secret,
    unpublished: row.hidden_at !== null,
    authorName: mine ? row.author_name : maskQnaName(row.author_name),
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    isMine: mine,
  };
}

/** attachments 가 undefined 면 키를 싣지 않는다(비회원, 결정 7). */
export function toDetail(
  row: QnaPost,
  uid: string | null,
  attachments: QnaAttachment[] | undefined,
): QnaPostDetail {
  const mine = isMine(row, uid);
  const intro =
    row.kind === "intro" &&
    row.org_name !== null &&
    row.org_type !== null &&
    row.contact_name !== null &&
    row.expected_users !== null
      ? {
          orgName: row.org_name,
          orgType: row.org_type,
          contactName: row.contact_name,
          expectedUsers: row.expected_users,
        }
      : null;
  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    title: row.title,
    body: row.body,
    isSecret: row.is_secret,
    authorName: mine ? row.author_name : maskQnaName(row.author_name),
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    isMine: mine,
    answer:
      row.answer_body !== null && row.answered_at !== null
        ? {
            body: row.answer_body,
            answeredAt: new Date(row.answered_at).toISOString(),
          }
        : null,
    ...(attachments
      ? {
          attachments: attachments.map((a) => ({
            id: a.id,
            originalName: a.original_name,
            mime: a.mime,
            byteSize: a.byte_size,
          })),
        }
      : {}),
    own: mine
      ? { authorOrg: row.author_org, intro, redacted: row.redacted_at !== null }
      : null,
  };
}
