-- 지정 발행 쿠폰(target_type 이 있는 행)은 특정 고객 전용이라 공개 읽기에서 뺀다.
-- 옛 정책 "coupons public read"(is_active = true)는 anon 과 authenticated 모두에게 모든 활성 쿠폰 행을 열었다.
-- 대상 쿠폰의 target_tenant_ids 와 조건이 그대로 드러나므로 대상 없는 쿠폰만 남긴다.
-- 마이페이지 주문 내역은 사용자 토큰으로 coupon_redemptions 안의 coupons(title)을 읽는다.
-- 그래서 쓴 고객은 자기가 쓴 대상 쿠폰만 읽도록 authenticated 정책을 하나 더 둔다.
-- 서브쿼리는 호출자의 coupon_redemptions RLS(select own, select pair)를 그대로 따른다. 읽는 범위는 이전보다 넓어지지 않는다.

DROP POLICY IF EXISTS "coupons public read" ON "public"."coupons";

CREATE POLICY "coupons public read" ON "public"."coupons" FOR SELECT
  USING (("is_active" = true) AND ("target_type" IS NULL));

CREATE POLICY "coupons redeemer read" ON "public"."coupons" FOR SELECT TO "authenticated"
  USING (
    ("is_active" = true)
    AND ("target_type" IS NOT NULL)
    AND EXISTS (SELECT 1 FROM "public"."coupon_redemptions" "r" WHERE "r"."coupon_id" = "coupons"."id")
  );
