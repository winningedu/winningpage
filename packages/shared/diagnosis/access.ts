// 학습진단 진입 판정 계약. POST /api/diagnosis/access 의 응답 스키마다(요청 바디는 없다).
// 이 응답은 안내용이다. 차단 권위는 consume_diagnosis_attempt RPC 하나뿐이다(packages/shared/diagnosis/consume.ts).
// quotaRemaining 이 null 이면 무제한이다(0 이 아니다). tenantReason 은 기관 기준(스쿨멘토, 이용 기간 안의 프리미엄 회원) 응답에만 있다.

import { z } from "zod";

export const diagnosisAccessResponse = z.looseObject({
  allowed: z.boolean(),
  freeAvailable: z.boolean(),
  quotaRemaining: z.int().nullable(),
  quotaTotal: z.int().nullable(),
  planEndsAt: z.string().nullable(),
  tenantReason: z.string().nullable().optional(),
});
