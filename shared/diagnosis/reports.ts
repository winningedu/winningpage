// GET /api/diagnosis/reports?profileId=... : 한 프로필의 학습진단 리포트 목록(최신순, payload 제외).
// 본인, 승인된 연결의 학부모, 관리자만 본다. 권한이 없으면 옛 RLS 처럼 오류가 아니라 빈 목록이다.

import { z } from "zod";

export const reportsQuery = z.object({ profileId: z.guid() });

export const reportListItem = z.object({
  attempt_id: z.string(),
  diagnosed_at: z.string(),
  schema_version: z.string(),
});

export const reportsResponse = z.object({ items: z.array(reportListItem) });

export type DiagnosisReportListItem = z.output<typeof reportListItem>;
