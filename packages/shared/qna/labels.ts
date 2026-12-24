// 온라인문의 유형, 상태, 기관 유형 값(packages/shared/qna/posts.ts)의 화면 이름. 게시판과 관리 화면과 엑셀이 같이 쓴다.

import type { QNA_ORG_TYPES, QnaKind, QnaStatus } from "#shared/qna/posts.js";

export const KIND_LABEL: Record<QnaKind, string> = {
  intro: "도입 문의",
  usage: "이용 문의",
  etc: "기타",
};

export const STATUS_LABEL: Record<QnaStatus, string> = {
  waiting: "답변대기",
  answered: "답변완료",
  received: "접수",
  consulting: "상담중",
  done: "완료",
  hold: "보류",
};

export const ORG_TYPE_LABEL: Record<(typeof QNA_ORG_TYPES)[number], string> = {
  school: "학교",
  institution: "기관",
  company: "기업",
  group: "단체",
};
