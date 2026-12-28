// GET /api/premium/report 계약. 선생님용 리포트 계약의 네 모양에 표지에 쓰는 학생 이름만 더한다.

import { z } from "zod";
import {
  growthReportSchema,
  inquiryReportSchema,
  performanceReportSchema,
  selfevalReportSchema,
} from "#shared/console/coaching/report.js";

export type PremiumReportView = z.output<typeof premiumReportViewSchema>;
export type PremiumReportViewService = z.output<
  typeof premiumReportViewServiceSchema
>;

/** 자기평가 리포트는 학생이 처음 열 때 만든다. 아직 없을 때의 404 code 다. */
export const PREMIUM_REPORT_NOT_BUILT = "PREMIUM_REPORT_NOT_BUILT";

/** 학습진단과 목표관리는 학생 화면을 그대로 열어 이 API 를 쓰지 않는다. */
export const premiumReportViewServiceSchema = z.enum([
  "growth",
  "performance",
  "selfeval",
  "inquiry",
]);

export const premiumReportViewQuerySchema = z.object({
  service: premiumReportViewServiceSchema,
  /** MY서비스 목록이 준 id. 목록에 없으면 404 다. */
  id: z.string().min(1),
  /** 계약 학부모가 고른 자녀. 학생은 비운다. */
  studentId: z.string().min(1).optional(),
});

const cover = { studentName: z.string().nullable() };

export const premiumReportViewSchema = z.discriminatedUnion("service", [
  growthReportSchema.extend(cover),
  performanceReportSchema.extend(cover),
  inquiryReportSchema.extend(cover),
  selfevalReportSchema.extend(cover),
]);
