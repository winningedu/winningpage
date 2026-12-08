-- 학생이 결제한 주문(동의만 함)의 자동 취소 실패 환불 신청은 결제한 학생 이름으로 만든다(REV-02#1, 사용자 결정 2026-12-07 학생 결제).
-- 직전 정의(20261207050908_auto_cancel_refund.sql)에서 user_id 와 requested_by 만 학부모 대신 결제자(orders.user_id)로 바꿨다. 학부모 결제 주문은 결제자가 학부모라 동작이 그대로다.
-- 제약(requested_by_pair, user_id_is_requester, parent_auto_approve)은 이 값으로 모두 지켜져 바꾸지 않는다. 소유자와 권한은 그대로다.

create or replace function public.fn_open_auto_cancel_refund(p_order_id text, p_kind text, p_paid_at timestamptz, p_method text, p_payment_key text, p_failure jsonb)
returns public.refund_requests
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order public.orders;
  v_raw   jsonb;
  v_row   public.refund_requests;
begin
  if p_kind not in ('card_cancel_failed', 'virtual_account_deposit') then
    raise exception 'auto_cancel_kind_unknown' using errcode = '22023';
  end if;

  -- 락 순서는 환불 함수들과 같다: advisory(주문), 주문 행.
  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  if v_order.approval_status not in ('rejected', 'superseded') then
    raise exception 'order_not_closed' using errcode = 'WC133';
  end if;

  -- 자동 취소가 이미 기록된 주문(fn_record_auto_cancel)은 돈이 돌아갔다. 신청을 새로 열지 않고 그 처리완료 행을 돌려준다.
  if jsonb_typeof(v_order.raw) = 'object' and v_order.raw ? 'auto_cancel' then
    select r.* into v_row
      from public.refund_requests r
     where r.order_id = p_order_id and r.created_by_system and r.status = 'completed'
     order by r.id
     limit 1;
    return v_row;
  end if;

  -- 실패 기록(카드)이나 입금 기록(가상계좌)을 주문 raw 에 얹는다. 토스 오류 코드는 이 기록에만 있고 고객이 보는 환불 사유에는 넣지 않는다.
  -- 가상계좌 입금은 환불처리(complete-refund)가 환불계좌를 실어 보내도록 raw.virtualAccount 를 채운다(승인 응답이 주문에 반영되지 않았을 수 있다).
  v_raw := case when jsonb_typeof(v_order.raw) = 'object' then v_order.raw else '{}'::jsonb end;
  if p_kind = 'card_cancel_failed' then
    v_raw := v_raw || jsonb_build_object('auto_cancel_error', p_failure);
  else
    v_raw := v_raw || jsonb_build_object('late_deposit', p_failure - 'virtualAccount');
    if p_failure ? 'virtualAccount' and not v_raw ? 'virtualAccount' then
      v_raw := v_raw || jsonb_build_object('virtualAccount', p_failure -> 'virtualAccount');
    end if;
  end if;

  -- 결제 키, 결제일, 수단은 승인 응답이 주문에 반영되지 않았을 수 있어 토스 조회 값으로 채운다. 환불처리가 payment_key 로 토스를 부른다.
  update public.orders
     set paid_at     = coalesce(paid_at, p_paid_at),
         method      = coalesce(method, p_method),
         payment_key = coalesce(payment_key, p_payment_key),
         raw         = v_raw
   where id = p_order_id;

  -- 주문당 하나. 웹훅 재전송은 이미 만든 신청을 그대로 돌려준다(반려된 것은 빼고, 완료된 것도 다시 만들지 않는다).
  select r.* into v_row
    from public.refund_requests r
   where r.order_id = p_order_id
     and r.created_by_system
     and r.status <> 'rejected'
   order by r.id
   limit 1;
  if v_row.id is not null then
    return v_row;
  end if;

  -- 결제한 사람 이름으로 만든다. 학부모 결제 주문은 orders.user_id 가 학부모라 지금까지와 같고, 학생 결제 주문(동의만 함)은 결제한 학생이다.
  -- requested_by = user_id = orders.user_id 는 학부모 또는 학생이라 refund_requests_requested_by_pair_check, refund_requests_user_id_is_requester_check 를 지키고,
  -- 승인(approved, 응답 시각 now())으로 만들어 refund_requests_parent_auto_approve_check 와 승인 짝 제약도 지킨다.
  insert into public.refund_requests (
    user_id, order_id, order_name, amount, reason, status,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, gross_amount, terms_version,
    created_by_system
  ) values (
    v_order.user_id, v_order.id, v_order.order_name, v_order.amount,
    case p_kind
      when 'card_cancel_failed' then '[자동 취소 실패] 반려하거나 대체한 신청에 늦게 승인된 결제를 환불합니다.'
      else '[입금 후 환불] 반려하거나 대체한 신청에 들어온 가상계좌 입금을 환불합니다.'
    end,
    'approved',
    v_order.student_profile_id, v_order.parent_profile_id, v_order.user_id,
    'approved', now(), v_order.amount, 'v10',
    true
  )
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) is '반려, 대체로 닫힌 주문에 늦게 온 결제를 돌려줄 시스템 환불 신청(결제한 사람 명의, 승인, 주문 전액)을 실패 또는 입금 기록과 한 트랜잭션에서 만든다. 학부모 결제 주문은 학부모, 학생 결제 주문은 결제한 학생 이름이다. card_cancel_failed 는 토스 자동 취소 실패, virtual_account_deposit 은 가상계좌 입금(계좌 없음). 주문당 하나를 다시 쓴다. 자동 취소가 이미 기록된 주문은 새로 열지 않고 그 처리완료 행을 돌려준다. 닫히지 않은 주문은 WC133.';

revoke all on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) to service_role;
