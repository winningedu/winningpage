// 온라인문의 보기 규칙(결정 4, 7). 잠긴 글 = 비밀글 또는 관리자 숨김 글. 남의 잠긴 글은 목록에서 제목을 가리고 상세, 첨부는 404 다.
// 응답으로 나가는 모양은 이 파일이 만든다. author_id, 관리자 칸, 가리기 전 원문은 여기서 골라 담지 않으므로 응답에 실리지 않는다.

import {
  QNA_SECRET_TITLE,
  type QnaIntro,
  type QnaKind,
  type QnaPostDetail,
  type QnaPostList,
  type QnaStatus,
} from "../../../shared/qna/posts.js";
import type { QnaMime } from "../../../shared/qna/uploads.js";
import { maskName } from "../console/maskName.js";

/** 보기 규칙이 읽는 글 열. 아래 두 상수와 같은 열이다. */
export interface QnaPostRow {
  id: string;
  number: number;
  kind: QnaKind;
  title: string;
  body: string;
  is_secret: boolean;
  author_id: string | null;
  author_name: string;
  author_org: string | null;
  status: QnaStatus;
  created_at: string;
  answer_body: string | null;
  answered_at: string | null;
  hidden_at: string | null;
  redacted_at: string | null;
  org_name: string | null;
  org_type: QnaIntro["orgType"] | null;
  contact_name: string | null;
  expected_users: number | null;
}

export interface QnaAttachmentRow {
  id: string;
  original_name: string;
  mime: QnaMime;
  byte_size: number;
}

export const QNA_POST_COLUMNS =
  "id, number, kind, title, body, is_secret, author_id, author_name, author_org, status, created_at, answer_body, answered_at, hidden_at, redacted_at, org_name, org_type, contact_name, expected_users";

/** 한 글자 이름은 "*" 하나로 가린다(maskName 은 한 글자를 그대로 둔다). */
export function maskQnaName(name: string): string {
  return Array.from(name).length < 2 ? "*" : maskName(name);
}

export function isLocked(row: Pick<QnaPostRow, "is_secret" | "hidden_at">) {
  return row.is_secret || row.hidden_at !== null;
}

export function isMine(row: Pick<QnaPostRow, "author_id">, uid: string | null) {
  return uid !== null && row.author_id === uid;
}

export function toListItem(
  row: QnaPostRow,
  uid: string | null,
): QnaPostList["items"][number] {
  const mine = isMine(row, uid);
  const locked = isLocked(row);
  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    title: locked && !mine ? QNA_SECRET_TITLE : row.title,
    locked,
    authorName: mine ? row.author_name : maskQnaName(row.author_name),
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    isMine: mine,
  };
}

/** attachments 가 undefined 면 키를 싣지 않는다(비회원, 결정 7). */
export function toDetail(
  row: QnaPostRow,
  uid: string | null,
  attachments: QnaAttachmentRow[] | undefined,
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
