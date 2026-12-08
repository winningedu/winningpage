-- 수동처리 현금 환불 완료(REV-01#17). 현금처리중 줄에 송금 증빙을 받아 완료로 바꾸고 이용권을 거둔다(fn_complete_cash_refund 와 같은 증빙 규칙 WC130).
-- 처리일은 환불 처리 대장에 올라간 시각이라 cash_pending_at 을 그대로 둔다. 락 순서는 fn_complete_refund 와 같다: advisory(주문), 환불 줄, 주문 행.
-- 현금처리중 수동처리 줄은 admin_refund_ledger 에 source = manual 로 올라 있어 현금 대기 목록이 그대로 읽는다. 두 원천의 id 가 겹칠 수 있으니 줄은 (source, id)로 가른다.
-- 오류 코드: WC130 증빙 없음, WC153 줄 없음, WC154 처리할 수 없는 상태.

create or replace function public.fn_manual_refund_complete_cash(p_manual_refund_id bigint, p_transfer_proof text) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
  v_order    public.orders;
  v_proof    text := nullif(btrim(p_transfer_proof), '');
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if v_proof is null then
    raise exception 'transfer_proof_required' using errcode = 'WC130';
  end if;

  select m.order_id into v_order_id
    from public.manual_refunds m
   where m.id = p_manual_refund_id;
  if v_order_id is null then
    raise exception 'manual_refund_not_found' using errcode = 'WC153';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.manual_refunds where id = p_manual_refund_id for update;
  select * into v_order from public.orders where id = v_row.order_id for update;

  if v_row.status <> 'cash_pending' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('manual_refund_id=%s status=%s', p_manual_refund_id, v_row.status);
  end if;

  update public.manual_refunds
     set status = 'completed',
         completed_at = now(),
         transfer_proof = v_proof
   where id = p_manual_refund_id
  returning * into v_row;

  perform public.fn_manual_refund_apply_completion(v_row.order_id, v_order.user_id, v_row.order_item_ids);

  return v_row;
end;
$$;

comment on function public.fn_manual_refund_complete_cash(bigint, text) is '수동처리 현금 환불 완료. 현금처리중 줄만 송금 증빙을 받아 완료로 바꾸고 고른 항목의 이용권을 거둔다. 처리일(cash_pending_at)은 바꾸지 않는다.';

revoke all on function public.fn_manual_refund_complete_cash(bigint, text) from public;
revoke all on function public.fn_manual_refund_complete_cash(bigint, text) from anon;
grant execute on function public.fn_manual_refund_complete_cash(bigint, text) to authenticated;
