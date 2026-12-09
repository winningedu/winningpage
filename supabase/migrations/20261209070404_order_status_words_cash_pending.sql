-- 상태 말(fn_order_status_words)이 보는 열린 신청에서 현금처리중을 뺀다(REV-01#12 L166, 소유자 결정 2026-12-09 r4 M7).
-- 결제 뒤 주문의 현금처리중 신청은 결제완료에 두고 환불대기로 세지 않는다. 취소 또는 실패한 주문의 현금처리중 늦은 입금 환불은 환불대기다(r4 M6).
-- fn_order_has_open_refund_request 는 그대로 둔다. 수동처리 가능 여부(fn_manual_refund_available)와 매출 줄의 has_open_request 가 현금처리중도 열린 신청으로 보기 때문이다(REV-01#17).
-- fn_order_status_words 는 직전 정의(20261209063412_order_status_words_function.sql)에서 열린 신청을 보는 함수만 바꿨다. 시그니처가 같아 권한 부여는 그대로다.
-- 읽기 전용이다.

create or replace function public.fn_order_status_open_refund_request(p_order_id text) returns boolean
  language sql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
  select exists (
    select 1
      from public.refund_requests r
      join public.orders o on o.id = r.order_id
     where r.order_id = p_order_id
       and r.approval_status <> 'rejected'
       and (r.status in ('requested', 'reviewing', 'approved', 'processing')
            or (r.status = 'cash_pending' and o.status in ('canceled', 'failed'))));
$$;

comment on function public.fn_order_status_open_refund_request(text) is '상태 말이 환불대기로 보는 열린 신청이 있는지(REV-01#12). 접수, 검토중, 승인, 처리중이고 학부모가 반려하지 않은 신청이다. 현금처리중은 취소 또는 실패한 주문(늦은 입금 환불)일 때만 센다. 서버 함수와 뷰 안에서만 부른다.';

revoke all on function public.fn_order_status_open_refund_request(text) from public, anon, authenticated;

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

  if public.fn_order_status_open_refund_request(o.id) then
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

comment on function public.fn_order_status_words(text) is '주문 하나의 상태 말(REV-01#12). status_word 는 결제대기, 결제완료, 환불대기, 환불완료, 결제취소, 입금기한만료 중 하나이고 partial 은 처리완료 환불이 있는 결제완료(일부 환불)다. 결제 뒤 주문의 현금처리중 신청은 결제완료에 두고 취소 또는 실패한 주문의 현금처리중 환불만 환불대기다. 없는 주문은 줄이 없다. 서버 함수와 뷰 안에서만 부른다.';
