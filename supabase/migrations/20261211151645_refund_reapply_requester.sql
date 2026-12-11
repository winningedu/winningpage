-- 반려된 자동 취소 실패 신청을 다시 신청하면 새 신청의 신청자는 실제로 다시 신청한 사람(auth.uid())이다.
-- 직전 정의(20261211091656_refund_memo_hidden_reapply.sql)는 옛 행의 requested_by 를 그대로 복사했다.
-- refund_requests_user_id_is_requester_check 가 user_id = requested_by 를 요구하므로 user_id 도 같은 값으로 쓴다.
-- 호출자는 학생(student_profile_id)이거나 학부모(parent_profile_id)라 requested_by_pair_check 를 지키고,
-- 승인 상태로 만들어 parent_auto_approve_check 도 지킨다. 락, 멱등 반환, 권한은 그대로다.

create or replace function public.fn_reapply_system_refund(p_refund_request_id bigint)
returns bigint
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order_id text;
  v_old      public.refund_requests;
  v_order    public.orders;
  v_new_id   bigint;
begin
  select r.order_id into v_order_id from public.refund_requests r where r.id = p_refund_request_id;
  if v_order_id is null then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  -- 락 순서는 환불 함수들과 같다: advisory(주문), 신청 행.
  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_old from public.refund_requests where id = p_refund_request_id for update;
  if not found then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  if auth.uid() is distinct from v_old.user_id
     and auth.uid() is distinct from v_old.parent_profile_id then
    raise exception 'not_refund_parent' using errcode = 'WC027';
  end if;

  if not v_old.created_by_system or v_old.status <> 'rejected' then
    raise exception 'refund_reapply_not_allowed' using errcode = 'WC168';
  end if;

  -- 주문당 열려 있거나 끝난 시스템 신청은 하나다. 다시 보낸 요청은 그 신청을 돌려준다.
  select r.id into v_new_id
    from public.refund_requests r
   where r.order_id = v_order_id
     and r.created_by_system
     and r.status <> 'rejected'
   order by r.id
   limit 1;
  if v_new_id is not null then
    return v_new_id;
  end if;

  select * into v_order from public.orders where id = v_order_id;

  -- fn_open_auto_cancel_refund 가 만드는 신청과 같다. 계좌는 비우고, 가상계좌 건은 마이페이지에서 다시 넣는다.
  -- 환급 기한은 주문의 결제일에서 세므로 다시 신청해도 옮겨지지 않는다.
  insert into public.refund_requests (
    user_id, order_id, order_name, amount, reason, status,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, gross_amount, terms_version,
    created_by_system
  ) values (
    auth.uid(), v_order.id, v_order.order_name, v_order.amount,
    '자동 취소 실패',
    'approved',
    v_old.student_profile_id, v_old.parent_profile_id, auth.uid(),
    'approved', now(), v_order.amount, v_old.terms_version,
    true
  )
  returning id into v_new_id;

  return v_new_id;
end;
$$;

revoke all on function public.fn_reapply_system_refund(bigint) from public;
revoke all on function public.fn_reapply_system_refund(bigint) from anon;
grant execute on function public.fn_reapply_system_refund(bigint) to authenticated;
grant execute on function public.fn_reapply_system_refund(bigint) to service_role;
