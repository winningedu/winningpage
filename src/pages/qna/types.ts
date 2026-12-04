// 온라인문의 글쓰기와 수정 화면이 같이 쓰는 입력 모양(QnaPostForm, QnaWrite, QnaEdit, draft).

import type { QNA_ORG_TYPES, QnaKind } from "../../../shared/qna/posts.js";

/** 입력 중인 첨부. pending 은 이번 화면에서 올려 아직 글에 붙지 않은 것(빼거나 취소하면 버린다). */
export interface FormAttachment {
  id: string;
  name: string;
  byteSize: number;
  pending: boolean;
}

/** 도입 문의 추가 칸. 입력 중에는 글자로 두고 보낼 때 계약 모양으로 바꾼다. */
export interface IntroInput {
  orgName: string;
  orgType: (typeof QNA_ORG_TYPES)[number] | "";
  contactName: string;
  expectedUsers: string;
}

export interface QnaFormValues {
  kind: QnaKind | "";
  title: string;
  body: string;
  isSecret: boolean;
  intro: IntroInput;
  attachments: FormAttachment[];
}
