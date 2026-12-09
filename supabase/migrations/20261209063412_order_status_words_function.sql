-- 주문 하나의 상태 말을 정하는 규칙을 함수 하나에 둔다(REV-01#12, 소유자 결정 2026-12-09). 매출 상세, 마이페이지, 환불 완료 처리가 같은 말을 쓴다.
-- 말은 붙여 쓴다(결제대기, 결제완료, 환불대기, 환불완료, 결제취소, 입금기한만료). 마이페이지는 띄어 쓴 말로 바꿔 보인다. 일부 환불은 말을 새로 만들지 않고 partial 로 돌려준다.
-- 환불완료는 이용권을 모두 거뒀거나, 남은 이용권이 없고 처리완료만 센 남은 금액(낸 금액에서 처리완료 환불 신청과 처리완료 수동처리를 뺀 값)이 0이고 대장 줄이 하나 이상 있을 때만이다.
-- 남은 금액은 fn_refund_max_amount 가 아니다. 그 값은 현금처리중과 처리 중 수동처리도 빼서 환불이 끝나기 전에 0이 될 수 있다.
-- 열린 신청이 있으면 환불대기다. 수동처리 현금처리중만 있으면 결제완료에 둔다. 결제 뒤 취소된 주문은 처리완료 환불이 있으면 환불완료, 없으면 결제취소다.
-- 입금기한만료는 결제사 원본 상태가 EXPIRED 이거나 입금 대기 가상계좌의 입금기한(virtualAccount.dueDate)이 지난 주문이다.
-- 읽기 전용이다. 서버 함수와 뷰 안에서만 부른다.

create or replace function public.fn_order_completed_refund_amount(p_order_id text) returns integer
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select (
    coalesce((select sum(r.amount)
                from public.refund_requests r
               where r.order_id = p_order_id
                 and r.status = 'completed'), 0)
    + coalesce((select sum(m.amount)
                  from public.manual_refunds m
                 where m.order_id = p_order_id
                   and m.status = 'completed'), 0)
  )::integer;
$$;

comment on function public.fn_order_completed_refund_amount(text) is '주문의 처리완료 환불 합계. 처리완료 환불 신청과 처리완료 수동처리를 더하고 현금처리중과 처리 중은 세지 않는다. 서버 함수와 뷰 안에서만 부른다.';

revoke all on function public.fn_order_completed_refund_amount(text) from public, anon, authenticated;

create or replace function public.fn_order_virtual_account_expired(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select coalesce((
    select (o.raw ->> 'status') = 'EXPIRED'
           or (o.status = 'waiting_deposit'
               and (o.raw -> 'virtualAccount' ->> 'dueDate')::timestamptz < now())
      from public.orders o
     where o.id = p_order_id
  ), false);
$$;

comment on function public.fn_order_virtual_account_expired(text) is '입금 기한이 끝난 가상계좌 주문인지. 결제사 원본 상태가 EXPIRED 이거나 입금 대기 주문의 입금기한(virtualAccount.dueDate)이 지났으면 참이다. 서버 함수와 뷰 안에서만 부른다.';

revoke all on function public.fn_order_virtual_account_expired(text) from public, anon, authenticated;

create or replace function public.fn_order_status_words(p_order_id text) returns table (status_word text, partial boolean)
  language plpgsql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  o public.orders;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    return;
  end if;

  if public.fn_order_virtual_account_expired(o.id) then
    return query select '입금기한만료'::text, false;
    return;
  end if;

  if o.status in ('pending', 'waiting_deposit') then
    return query select '결제대기'::text, false;
    return;
  end if;

  if public.fn_order_has_open_refund_request(o.id) then
    return query select '환불대기'::text, false;
    return;
  end if;

  if o.status in ('canceled', 'failed') then
    if public.fn_order_completed_refund_amount(o.id) > 0 then
      return query select '환불완료'::text, false;
    else
      return query select '결제취소'::text, false;
    end if;
    return;
  end if;

  if o.status = 'refunded'
     or public.fn_order_all_passes_revoked(o.id)
     or (not public.fn_order_has_live_pass(o.id)
         and o.amount - public.fn_order_completed_refund_amount(o.id) <= 0
         and (exists (select 1 from public.refund_requests r
                       where r.order_id = o.id and r.status in ('completed', 'cash_pending'))
              or exists (select 1 from public.manual_refunds m
                          where m.order_id = o.id and m.status in ('completed', 'cash_pending')))) then
    return query select '환불완료'::text, false;
    return;
  end if;

  return query select '결제완료'::text, public.fn_order_completed_refund_amount(o.id) > 0;
end;
$$;

comment on function public.fn_order_status_words(text) is '주문 하나의 상태 말(REV-01#12). status_word 는 결제대기, 결제완료, 환불대기, 환불완료, 결제취소, 입금기한만료 중 하나이고 partial 은 처리완료 환불이 있는 결제완료(일부 환불)다. 없는 주문은 줄이 없다. 서버 함수와 뷰 안에서만 부른다.';

revoke all on function public.fn_order_status_words(text) from public, anon, authenticated;
