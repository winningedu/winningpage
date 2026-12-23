// 온라인문의 관리 화면과 엑셀이 같이 쓰는 표시 글자. 유형, 상태, 기관 유형 이름은 packages/shared/qna/labels.ts 에 있다.

import { ORG_TYPE_LABEL } from "@winning/shared/qna/labels.js";
import type { QnaIntro } from "@winning/shared/qna/posts.js";

/** 목록 작성자 옆 도입 문의 기관 정보. 예: (위닝고등학교, 학교, 120명) */
export function introSummary(intro: QnaIntro): string {
  return `(${intro.orgName}, ${ORG_TYPE_LABEL[intro.orgType]}, ${intro.expectedUsers.toLocaleString()}명)`;
}
