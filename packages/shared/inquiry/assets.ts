// 심화탐구 출발 자산 저장 계약. POST /api/inquiry/assets 의 요청과 응답(명세 No.31, 36~43, 개발계획 부록 A 2번).
// 오류: INVALID_BODY 400(자산 검증 실패면 extra code, index), NO_ENTITLEMENT 403, RECORD_NOT_FOUND 404, PLAN_ITEM_NOT_FOUND 404,
//       SESSION_NOT_FOUND 404, SESSION_NOT_OPEN 409, SESSION_LOCKED 409.

import { z } from "zod";
import { assetInputSchema, assetViewSchema } from "#shared/inquiry/contract.js";

export type AssetsBody = z.input<typeof assetsBody>;
export type AssetsResponse = z.output<typeof assetsResponse>;

export const assetsBody = z.object({
  sessionId: z.string(),
  items: z.array(assetInputSchema),
  planItemId: z.string().nullable(),
});

export const assetsResponse = z.object({
  assets: z.array(assetViewSchema),
  /** NO_SUBJECT_ASSET, LINK_MATERIAL_LACKING 중 해당하는 코드. */
  warnings: z.array(z.string()),
  planItemId: z.string().nullable(),
});
