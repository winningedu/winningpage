// POST /api/console/memos/hide 계약. 작성자만 자기 메모를 화면에서 숨긴다.

import { z } from "zod";

export const memoHideRequestSchema = z.object({
  memoId: z.string().min(1),
});

/** 돌려줄 값이 없다. */
export const memoHideResponseSchema = z.object({});
