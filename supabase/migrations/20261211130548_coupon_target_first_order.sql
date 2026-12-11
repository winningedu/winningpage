-- 발행 대상이 있는 쿠폰은 쓰는 시점에 대상만 판정한다(CPN-02#3). 첫 주문 조건의 자동발급과 함께 둘 수 없다(CPN-03#3).
alter table public.coupons drop constraint coupons_grant_on_first_order_check;
alter table public.coupons add constraint coupons_grant_on_first_order_check
  check (not grant_on_first_order or (grant_type = 'granted' and not grant_on_signup and target_type is null));
