// GET /api/console/coaching/report 계약. W9b 리포트 보기 전용(글만, 인쇄와 내려받기 없음).

import { z } from "zod";
import { serviceKeySchema } from "../coaching.js";

export type ReportView = z.output<typeof coachingReportResponseSchema>;

export const coachingReportQuerySchema = z.object({
  studentId: z.string().min(1),
  service: serviceKeySchema,
});

export const coachingReportResponseSchema = z.object({
  title: z.string(),
  /** 수행평가 리포트만 요약 문장이 있다. 나머지는 빈 문자열이다. */
  summary: z.string(),
  sections: z.array(z.object({ title: z.string(), text: z.string() })),
});
