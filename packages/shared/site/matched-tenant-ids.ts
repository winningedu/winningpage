// GET /api/site/matched-tenant-ids?studentProfileId=... : 로그인 사용자가 소속으로 확인받을 수 있는 tenant id 목록(rpc fn_matched_tenant_ids).
// 로그인이 필요하다. 상품과 푸터 이미지의 소속 한정 노출 판단에 쓴다.

import { z } from "zod";

export const matchedTenantIdsQuery = z.object({
  /** 호출자와 연결된 학생의 프로필 id. 없으면 본인과 연결된 상대만 본다. */
  studentProfileId: z.uuid().optional(),
});

export const matchedTenantIdsResponse = z.object({
  ids: z.array(z.string()),
  /** 내 기관이 없거나 모두 "기타"(is_catch_all)면 참. 없으면 거짓으로 읽는다. */
  isGeneralCustomer: z.boolean().exactOptional(),
});
