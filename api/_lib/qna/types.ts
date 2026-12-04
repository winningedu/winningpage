// 온라인문의 서버 도우미와 라우트가 함께 쓰는 DB 열 모양. 타입만 둔다.

import type {
  QnaIntro,
  QnaKind,
  QnaStatus,
} from "../../../shared/qna/posts.js";
import type { QnaMime } from "../../../shared/qna/uploads.js";

/** 보기 규칙이 읽는 글 열. visibility.ts 의 QNA_POST_COLUMNS 와 같은 열이다. */
export interface QnaPost {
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

export interface QnaAttachment {
  id: string;
  original_name: string;
  mime: QnaMime;
  byte_size: number;
}
