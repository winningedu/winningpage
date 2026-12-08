-- 최대 환불 금액(REV-01-2#5). 고객이 실제로 낸 금액(orders.amount, 쿠폰으로 깎인 금액 제외)에서 환불 처리 대장에 올라간 환불을 모두 뺀 값이다.
-- 온라인 신청은 처리완료와 현금처리중, 수동처리는 처리 중 예약과 처리완료와 현금처리중을 뺀다.
-- 카드 환불이 넘지 못하는 결제사 쪽 상한(balanceAmount)은 API 가 따로 본다.

create or replace function public.fn_refund_max_amount(p_order_id text) returns integer
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select coalesce((
    select greatest(0,
             o.amount
             - coalesce((select sum(r.amount)
                           from public.refund_requests r
                          where r.order_id = o.id
                            and r.status in ('completed', 'cash_pending')), 0)
             - coalesce((select sum(m.amount)
                           from public.manual_refunds m
                          where m.order_id = o.id
                            and m.status in ('processing', 'completed', 'cash_pending')), 0))::integer
      from public.orders o
     where o.id = p_order_id
  ), 0);
$$;

comment on function public.fn_refund_max_amount(text) is '최대 환불 금액(REV-01-2#5). orders.amount 에서 처리완료와 현금처리중인 온라인 환불, 처리 중과 처리완료와 현금처리중인 수동처리 환불을 뺀 값이다. 없는 주문은 0. 서버 함수 안에서만 부른다.';

revoke all on function public.fn_refund_max_amount(text) from public, anon, authenticated;
