// 승인된 학부모 연결 조회 계약. GET /api/mypage/approved-parent-link?student_id= 의 요청, 응답 스키마.
// 학생의 결제 요청(수강신청) 자격 판정에 쓴다. 연결이 없으면 link 가 null 이다.

import { z } from "zod";
import { uuidId } from "#shared/http/params.js";

export const approvedParentLinkQuery = z.object({ student_id: uuidId });

export const approvedParentLinkResponse = z.looseObject({
  link: z.looseObject({ id: z.string(), parent_id: z.string() }).nullable(),
});
