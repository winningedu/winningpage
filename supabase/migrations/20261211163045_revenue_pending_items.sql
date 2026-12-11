-- 매출 상세의 결제대기 줄(REV-01#12): 가상계좌를 발급받고 아직 입금하지 않은 주문(orders.status = 'waiting_deposit')의 상품 줄.
-- 카드 결제를 시작만 했거나 실패한 주문(pending, failed), 입금 전에 취소된 주문(canceled), 기한이 지난 가상계좌는 싣지 않는다.
-- 매출 내역 뷰(admin_revenue_items)는 바꾸지 않는다. 그 뷰를 읽는 정산(fn_settlement_days), 기관 요약, 매출조정과 매출취소가 결제대기 줄을 세지 않게 따로 둔다(REV-01#12.9).
-- 결제 일시(paid_at)는 비어 있고 listed_at 이 주문을 만든 시각이다. 결제일 기간과 늦은 것부터의 정렬은 listed_at 을 쓴다.
-- 금액은 입금 전이라 쿠폰 할인만 판매가 비율로 나눈다(입금되면 매출 내역 뷰의 안분으로 바뀐다).
-- 환불, 매출조정, 처리 중 수동처리와 열린 신청은 없다(버튼 없음, REV-01#12.9).

create or replace view public.admin_revenue_pending_items
with (security_invoker = on) as
with item_base as (
  select
    oi.id as order_item_id,
    oi.order_id,
    oi.service_key,
    oi.name as item_name,
    coalesce(oi.quantity, 1) as quantity,
    coalesce(oi.list_price, oi.price, 0) * coalesce(oi.quantity, 1) as list_amount,
    oi.price * coalesce(oi.quantity, 1) as price_amount,
    o.amount as order_amount,
    o.user_id as payer_profile_id,
    o.student_profile_id,
    o.created_at as listed_at,
    o.method,
    o.raw,
    sum(oi.price * coalesce(oi.quantity, 1)) over (partition by oi.order_id) as order_price_total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'waiting_deposit'
    and not public.fn_order_virtual_account_expired(o.id)
    and not public.fn_test_payment_held(o.is_test_payment)
), item_amounts as (
  select
    b.*,
    (b.list_amount - b.price_amount)::numeric
      + coalesce(
          div(
            greatest(b.order_price_total - b.order_amount, 0)::numeric * b.price_amount,
            nullif(b.order_price_total, 0)::numeric
          ),
          0::numeric
        ) as discount_amount
  from item_base b
)
select
  a.order_item_id,
  a.order_id,
  null::timestamptz as paid_at,
  a.listed_at,
  'waiting_deposit'::text as order_status,
  a.method,
  a.payer_profile_id,
  payer.name as payer_name,
  payer.email as payer_email,
  a.student_profile_id,
  student.name as student_name,
  a.service_key,
  a.item_name,
  a.quantity,
  a.list_amount,
  a.discount_amount,
  a.list_amount::numeric - a.discount_amount as paid_amount,
  0::bigint as refunded_amount,
  'normal'::text as revenue_status,
  a.list_amount::numeric - a.discount_amount as net_amount,
  (a.raw -> 'card') ->> 'issuerCode' as card_issuer_code,
  (a.raw -> 'card') ->> 'approveNo' as approve_no,
  (a.raw -> 'easyPay') ->> 'provider' as easy_pay_provider,
  false as manual_refund_available,
  0 as order_refunded_amount,
  false as has_open_request,
  null::bigint as open_refund_request_id,
  false as has_ledger_row,
  false as has_cash_pending,
  false as has_live_pass,
  false as all_passes_revoked,
  0 as max_refund_amount,
  '결제대기'::text as status_word,
  false as status_partial,
  false as has_processing_manual_refund,
  null::uuid as processing_manual_refund_window_key,
  payer.phone as payer_phone
from item_amounts a
left join public.profiles payer on payer.id = a.payer_profile_id
left join public.profiles student on student.id = a.student_profile_id;

revoke all on public.admin_revenue_pending_items from anon, authenticated;
