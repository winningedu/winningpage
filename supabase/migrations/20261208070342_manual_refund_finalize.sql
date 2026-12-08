-- 수동처리 카드 환불 확정(REV-01#17). API 가 토스 취소를 마친 뒤 처리 중 예약을 완료로 바꾸고 이용권을 거둔다.
-- 락 순서는 fn_complete_refund 와 같다: advisory(주문), 환불 줄, 주문 행. 이미 완료한 줄은 그대로 돌려줘 재시도가 두 번 거두지 않는다.
-- 이용권 회수와 주문 종결은 완료 때 한다(기존 fn_complete_refund 동작). 언제 거두는지는 캐논 남은 질문(REV-01-2#10 마지막 줄)이라 새로 정하지 않았다.
-- 쿠폰 복원은 이 함수 범위 밖이라 하지 않는다.
-- 오류 코드: WC153 줄 없음, WC154 처리할 수 없는 상태.

-- 완료 뒷일. 선택한 항목의 이용권을 거두고 살아 있는 부여가 하나도 없을 때만 주문을 환불로 닫는다(fn_complete_refund 와 같은 판정).
-- 이용권이 남은 항목이 없어 항목을 고르지 않은 금액 환불은 거둘 것이 없다. finalize 와 현금 완료가 함께 쓰는 내부 함수다.
create or replace function public.fn_manual_refund_apply_completion(p_order_id text, p_user_id uuid, p_order_item_ids bigint[]) returns void
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
begin
  if p_order_item_ids is not null and cardinality(p_order_item_ids) > 0 then
    perform public.fn_revoke_program_access_for_order(
      p_order_id, p_user_id, 'refunded', 'refund_completed', p_order_item_ids);
  end if;

  if not exists (
    select 1
      from public.program_access_grants g
     where g.order_id = p_order_id
       and g.revoked_at is null
  ) then
    update public.orders
       set status = 'refunded'
     where id = p_order_id;
  end if;
end;
$$;

comment on function public.fn_manual_refund_apply_completion(text, uuid, bigint[]) is '수동처리 환불 완료 뒷일. 고른 항목의 이용권을 거두고 살아 있는 부여가 없으면 주문을 환불로 닫는다. 서버 함수 안에서만 부른다.';

revoke all on function public.fn_manual_refund_apply_completion(text, uuid, bigint[]) from public, anon, authenticated;

create or replace function public.fn_manual_refund_finalize(p_window_key text, p_toss_cancel jsonb) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
  v_order    public.orders;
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
  select * into v_order from public.orders where id = v_row.order_id for update;

  if v_row.status = 'completed' then
    return v_row;
  end if;

  if v_row.status <> 'processing' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('window_key=%s status=%s', p_window_key, v_row.status);
  end if;

  update public.manual_refunds
     set status = 'completed',
         completed_at = now(),
         toss_cancel = p_toss_cancel
   where id = v_row.id
  returning * into v_row;

  perform public.fn_manual_refund_apply_completion(v_row.order_id, v_order.user_id, v_row.order_item_ids);

  return v_row;
end;
$$;

comment on function public.fn_manual_refund_finalize(text, jsonb) is '수동처리 카드 환불 확정. 처리 중 예약만 완료로 바꾸고 토스 취소 응답을 남기며 고른 항목의 이용권을 거둔다. 이미 완료한 줄은 그대로 돌려준다.';

revoke all on function public.fn_manual_refund_finalize(text, jsonb) from public;
revoke all on function public.fn_manual_refund_finalize(text, jsonb) from anon;
grant execute on function public.fn_manual_refund_finalize(text, jsonb) to authenticated;
