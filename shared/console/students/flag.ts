// POST, DELETE /api/console/students/flag 계약(W6a 특이학생 지정과 해제). 지정은 본문 { studentId }, 해제는 쿼리 ?studentId= 이다.
// 응답: { flagged }(지정하면 true, 해제하면 false).

import { z } from "zod";

export const flagBodySchema = z.object({ studentId: z.string().min(1) });

export const flagQuerySchema = z.object({ studentId: z.string().min(1) });

export const flagResponseSchema = z.object({ flagged: z.boolean() });
