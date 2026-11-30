// PUT /api/console/counsel-status 계약. 입시 상담코칭(W10)이 상담 상태를 절대값으로 정한다.
// 요청: { studentId, status }. 응답: { status, changedAt }(변경 일자, 상태 행이 없던 학생이 미지정으로 정하면 null).

import { z } from "zod";

export type CounselStatus = z.output<typeof counselStatusSchema>;

// counsel_statuses.status 는 text 라 DB 는 값을 가리지 않는다. 화면과 서버는 네 값만 쓴다.
export const counselStatusSchema = z.enum([
  "unset",
  "scheduled",
  "done",
  "needed",
]);

export const counselStatusRequestSchema = z.object({
  studentId: z.string().min(1),
  status: counselStatusSchema,
});

export const counselStatusResponseSchema = z.object({
  status: counselStatusSchema,
  changedAt: z.string().nullable(),
});
