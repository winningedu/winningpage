-- 상품 노출 기간(PRD-02#7). 운영자가 달력에서 고른 날짜라 date 로 둔다.
-- 둘 다 비우면 기간으로 가리지 않는다. 결제 마감 시각(sale_ends_at)과는 다른 값이다.

alter table public.products
  add column display_starts_on date,
  add column display_ends_on date;

comment on column public.products.display_starts_on is '노출 시작 일자. NULL = 기간 없음. display_ends_on 과 함께만 넣는다.';
comment on column public.products.display_ends_on is '노출 마감 일자. NULL = 기간 없음. display_starts_on 과 함께만 넣는다.';

alter table public.products
  add constraint products_display_period_check
  check (
    (display_starts_on is null) = (display_ends_on is null)
    and (display_starts_on is null or display_starts_on <= display_ends_on)
  );
