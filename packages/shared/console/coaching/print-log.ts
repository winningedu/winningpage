// POST /api/console/coaching/print-log 계약. 개인종합코칭 PDF 를 열 때 접근 로그를 남긴다.

import { z } from "zod";

export type PrintLogRequest = z.input<typeof printLogRequestSchema>;

export const printLogRequestSchema = z.object({
  studentId: z.string().min(1),
});

/** 돌려줄 값이 없다. */
export const printLogResponseSchema = z.object({});
