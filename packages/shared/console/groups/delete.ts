// POST /api/console/groups/delete 요청과 응답 계약. 그룹 삭제(W11, soft delete)다.

import { z } from "zod";

export const deleteGroupRequestSchema = z.object({
  groupId: z.string().min(1),
});

export const deleteGroupResponseSchema = z.object({});
