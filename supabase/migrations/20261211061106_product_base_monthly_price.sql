-- 장기이용 할인 상품의 기준 월 정가(PRD-02#11.3). 환불할 때 실제 이용기간을 이 월 정액요금 정가로 다시 계산한다.
-- 기존 행은 비워 둔다. 새 상품은 API 가 장기이용 할인 상품일 때만 값을 요구한다.

alter table public.products
    add column base_monthly_price integer,
    add constraint products_base_monthly_price_positive_check check (base_monthly_price > 0);

comment on column public.products.base_monthly_price is '장기이용 할인 상품의 기준 월 정가(원). NULL = 장기이용 할인 상품이 아니다.';
