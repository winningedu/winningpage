// GET /api/site/matched-tenant-ids?studentProfileId=... : 로그인 사용자가 소속으로 확인받을 수 있는 tenant id 목록(rpc fn_matched_tenant_ids).
// 로그인이 필요하다. 상품과 푸터 이미지의 소속 한정 노출 판단에 쓴다.

import { z } from "zod";

export const matchedTenantIdsQuery = z.object({
  /** 호출자와 연결된 학생의 프로필 id. 없으면 본인과 연결된 상대만 본다. */
  studentProfileId: z.uuid().optional(),
  /** "true" 면 보는 사람 본인과 연결된 그 학생의 소속만 준다(상품 노출용, PRD-04#6.4). */
  narrow: z.literal("true").optional(),
});

export const matchedTenantIdsResponse = z.object({
  ids: z.array(z.string()),
});
