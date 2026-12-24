// 본사 프리미엄 지정 API 계약(/api/admin/premium-designations). 서버(apps/api/_routes/admin/premium-designations.ts)가 이 모양으로 돌려준다.

import { z } from "zod";
import { pageParam } from "#shared/common/pagination.js";

export type DesignationList = z.output<typeof designationListSchema>;

export const designationListQuery = z.object({ page: pageParam });

export const designationItemSchema = z.object({
  id: z.string(),
  studentId: z.string(),
  studentName: z.string().nullable(),
  tenantName: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  timeZone: z.string(),
  releasedAt: z.string().nullable(),
  version: z.number(),
  /** 해제됐는데 소속이 아직 프리미엄 기관이다("소속 정리 필요"). */
  needsCleanup: z.boolean(),
  restoreReason: z.string().nullable(),
  /** 직전 소속으로 돌아갔는데 올해 반이 없다("반 배정 필요"). */
  classNeeded: z.boolean(),
});

export const designationListSchema = z.object({
  items: z.array(designationItemSchema),
  total: z.number(),
});
