// 본사 프리미엄 지정 API 계약(/api/admin/premium-designations). 서버(apps/api/_routes/admin/premium-designations.ts)가 이 모양으로 돌려준다.

import { z } from "zod";
import { pageParam } from "#shared/common/pagination.js";

export type DesignationList = z.output<typeof designationListSchema>;
export type DesignationDetail = z.output<typeof designationDetailSchema>;
export type DesignationContact = z.output<typeof designationContactSchema>;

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

/** 경로 :id 가 지정 기록 uuid 인 라우트. */
export const designationIdParams = z.object({ id: z.guid() });

/** GET /:id. 휴대폰은 가린 값이고 원본은 GET /:id/contact 로 받는다. */
export const designationDetailSchema = designationItemSchema.extend({
  phone: z.string().nullable(),
  birthDate: z.string().nullable(),
  under14Consent: z.boolean(),
  parentShareConsent: z.boolean(),
  /** 연결된 계약 학부모. 비활성(탈퇴) 학부모는 null 이다. */
  contractParent: z
    .object({ id: z.string(), name: z.string().nullable() })
    .nullable(),
});

export const designationContactSchema = z.object({
  phone: z.string().nullable(),
});

export const designationListSchema = z.object({
  items: z.array(designationItemSchema),
  total: z.number(),
});
