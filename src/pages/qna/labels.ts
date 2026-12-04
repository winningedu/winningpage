// 온라인문의 게시판 화면 글자. 유형, 상태, 기관 유형 값(shared/qna/posts.ts)을 화면 이름으로 바꾼다.

import type {
  QNA_ORG_TYPES,
  QnaKind,
  QnaStatus,
} from "../../../shared/qna/posts.js";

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

/** 본인 잠긴 글의 열람 범위 안내(결정 3, 6). 글 보기 배지와 글쓰기 비밀글 칸이 같이 쓴다. */
export const SECRET_SCOPE = "작성자와 관리자만 볼 수 있어요";
