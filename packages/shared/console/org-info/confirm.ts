// POST /api/console/org-info/confirm 계약(W17 최종확인). 화면이 그린 기관 id 와 마지막으로 본 갱신 시각(org-info GET, PATCH 가 돌려준 tenants.updated_at)을 싣는다.

import { z } from "zod";

/** 브라우저가 보내는 모양. */
export type OrgInfoConfirmRequest = z.input<typeof orgInfoConfirmRequestSchema>;

export const orgInfoConfirmRequestSchema = z.object({
  tenantId: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const orgInfoConfirmResponseSchema = z.object({
  infoConfirmedAt: z.string(),
});
