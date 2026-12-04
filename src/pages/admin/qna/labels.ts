// 온라인문의 관리 화면과 엑셀이 같이 쓰는 표시 글자.

import type {
  QnaIntro,
  QnaKind,
  QnaStatus,
} from "../../../../shared/qna/posts.js";

export const KIND_LABELS: Record<QnaKind, string> = {
  intro: "도입 문의",
  usage: "이용 문의",
  etc: "기타",
};

export const STATUS_LABELS: Record<QnaStatus, string> = {
  waiting: "답변대기",
  answered: "답변완료",
  received: "접수",
  consulting: "상담중",
  done: "완료",
  hold: "보류",
};

export const ORG_TYPE_LABELS: Record<QnaIntro["orgType"], string> = {
  school: "학교",
  institution: "기관",
  company: "기업",
  group: "단체",
};

/** 목록 작성자 옆 도입 문의 기관 정보. 예: (위닝고등학교, 학교, 120명) */
export function introSummary(intro: QnaIntro): string {
  return `(${intro.orgName}, ${ORG_TYPE_LABELS[intro.orgType]}, ${intro.expectedUsers.toLocaleString()}명)`;
}
