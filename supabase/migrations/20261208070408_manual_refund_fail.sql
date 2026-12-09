-- 수동처리 카드 환불 실패 표시(REV-01#17). 결제사가 거절하면 처리 중 예약을 failed 로 바꾼다. 그 밖의 것은 건드리지 않는다.
-- failed 줄은 최대 환불 금액, 열린 신청 검사, 환불 처리 대장 어디에도 세지 않는다. 이미 failed 인 줄은 그대로 돌려준다.
-- 오류 코드: WC153 줄 없음, WC154 처리할 수 없는 상태.

create or replace function public.fn_manual_refund_fail(p_window_key text) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select m.order_id into v_order_id
    from public.manual_refunds m
   where m.window_key = p_window_key;
  if v_order_id is null then
    raise exception 'manual_refund_not_found' using errcode = 'WC153';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.manual_refunds where window_key = p_window_key for update;

  if v_row.status = 'failed' then
    return v_row;
  end if;

  if v_row.status <> 'processing' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('window_key=%s status=%s', p_window_key, v_row.status);
  end if;

  update public.manual_refunds
     set status = 'failed'
   where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.fn_manual_refund_fail(text) is '수동처리 카드 환불 실패 표시. 처리 중 예약만 failed 로 바꾼다. 이용권과 주문은 건드리지 않는다.';

revoke all on function public.fn_manual_refund_fail(text) from public;
revoke all on function public.fn_manual_refund_fail(text) from anon;
grant execute on function public.fn_manual_refund_fail(text) to authenticated;
