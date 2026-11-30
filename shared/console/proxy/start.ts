// POST /api/console/proxy/start 계약. 본사 관리자가 기관 콘솔을 대행하는 8시간 세션을 연다.

import { z } from "zod";

/** 브라우저가 보내는 모양. */
export type ProxyStartRequest = z.input<typeof proxyStartRequestSchema>;

export const PROXY_REASONS = [
  "admin_absent",
  "roster_proxy",
  "incident_support",
  "read_only",
] as const;

export const proxyStartRequestSchema = z.object({
  tenantId: z.string().min(1),
  reason: z.enum(PROXY_REASONS),
});

export const proxyStartResponseSchema = z.object({ sessionId: z.string() });
