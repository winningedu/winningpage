// 쿠폰 계약의 발행 운영 영역(CPN-02#8, #9, #10): 사용 기간, 수량, 상태.

import { z } from "zod";

export const couponIssueFields = {
  is_active: z.boolean(),
  // 임시저장(true)과 등록(false). 보내지 않으면 DB 값을 그대로 둔다.
  is_draft: z.boolean().optional(),
  // 두 컬럼 모두 date 라 날짜만 받는다. 시작일이 종료일보다 늦으면 DB CHECK 가 막는다.
  valid_from: z.iso.date().nullable(),
  valid_until: z.iso.date().nullable(),
  max_uses_per_user: z.int().nullable(),
  max_redemptions: z.int().nullable(),
  // 자동발급 발급분 기한(CPN-03#7): 발급받은 날부터 N일, 또는 제한 없음. 보내지 않으면 DB 값을 그대로 둔다.
  valid_days: z.int().nullable().optional(),
  no_expiry: z.boolean().optional(),
};

export const couponIssueRow = {
  valid_from: z.string().nullable(),
  valid_until: z.string().nullable(),
  max_uses_per_user: z.number().nullable(),
  max_redemptions: z.number().nullable(),
  is_active: z.boolean(),
  // 임시저장만 하고 아직 등록하지 않은 쿠폰이면 true, 종료하기를 누른 시각(CPN-01#8, #14).
  is_draft: z.boolean(),
  ended_at: z.string().nullable(),
  valid_days: z.number().nullable(),
  no_expiry: z.boolean(),
};
