// GET /api/diagnosis/report?attemptId=... : 학습진단 리포트 한 건(attempt_id 로).
// 본인, 승인된 연결의 학부모, 관리자만 본다. 없거나 권한이 없으면 같은 404 NOT_FOUND 다(옛 RLS 가 빈 결과로 둘을 구분하지 않았다).
// payload 와 snapshot 은 엔진이 저장한 jsonb 라 느슨하게 둔다(STEP1 규칙).

import { z } from "zod";

export const reportQuery = z.object({ attemptId: z.guid() });

export const reportResponse = z.object({
  attempt_id: z.string(),
  profile_id: z.string(),
  created_at: z.string(),
  diagnosed_at: z.string(),
  schema_version: z.string(),
  payload: z.unknown(),
  snapshot: z.unknown(),
});

export type DiagnosisReportRow = z.output<typeof reportResponse>;
