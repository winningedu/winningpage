// POST /api/console/students/extra-classes 와 POST /api/console/students/extra-classes/delete 계약(QA 65, 학생의 추가 반).
// 요청: { studentId, classId }. 응답: { changed }(실제로 더하거나 지웠으면 true, 이미 그 상태면 false).

import { z } from "zod";

export const extraClassRequestSchema = z.object({
  studentId: z.uuid(),
  classId: z.uuid(),
});

export const extraClassResponseSchema = z.object({ changed: z.boolean() });
