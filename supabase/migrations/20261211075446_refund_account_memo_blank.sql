-- 20261211061046_refund_account_reentry.sql 이 fn_set_system_refund_account 를 다시 정의하면서 반환 행의 관리자 메모를 비우던 줄이 빠졌다.
-- 그 정의에 20261211060735_refund_request_memo.sql 의 메모 비우기를 다시 넣는다. 나머지 판정, 권한, 설명은 그대로다.

create or replace function public.fn_set_system_refund_account(p_refund_request_id bigint, p_refund_bank text, p_refund_account text, p_refund_holder text, p_account_parent_named boolean default false)
returns public.refund_requests
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order_id           text;
  v_row                public.refund_requests;
  v_order              public.orders;
  v_normalized_account text;
  v_parent_named       boolean;
begin
  select r.order_id into v_order_id from public.refund_requests r where r.id = p_refund_request_id;
  if v_order_id is null then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  -- 락 순서는 환불 함수들(fn_complete_refund, fn_start_cash_refund)과 같다: advisory(주문), 신청 행.
  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  if not found then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  select * into v_order from public.orders where id = v_row.order_id;

  -- 결제한 사람(학부모 결제 주문은 학부모, 학생 결제 주문은 학생), 그 주문의 학부모, 환불 처리 권한 관리자가 넣을 수 있다.
  -- 관리자는 토스가 거절한 신청의 계좌를 결제한 사람에게 직접 받아 넣는다(REV-02-1#2).
  if auth.uid() is distinct from v_order.user_id
     and v_row.parent_profile_id is distinct from auth.uid()
     and not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_refund_parent' using errcode = 'WC027';
  end if;

  -- 관리자가 처리하기 전(승인)인 시스템 신청과, 토스가 계좌를 거절한 처리 전 신청(시스템, 고객)만 계좌를 받는다.
  -- 토스 취소가 기록된(toss_cancel) 신청은 돈이 이미 움직였을 수 있어 바꾸지 않는다.
  if not ((v_row.created_by_system and v_row.status = 'approved')
          or (v_row.refund_account_rejected_at is not null
              and v_row.approval_status = 'approved'
              and v_row.status in ('approved', 'processing')))
     or v_row.toss_cancel is not null then
    raise exception 'refund_account_not_settable' using errcode = 'WC134';
  end if;

  if not ((v_order.raw -> 'virtualAccount') is not null
          and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb) then
    raise exception 'refund_account_not_settable' using errcode = 'WC134';
  end if;

  v_normalized_account := regexp_replace(p_refund_account, '[^0-9]', '', 'g');
  if coalesce(btrim(p_refund_bank), '') = ''
     or coalesce(v_normalized_account, '') = ''
     or coalesce(btrim(p_refund_holder), '') = '' then
    raise exception 'refund_account_required_for_virtual_account' using errcode = 'WC058';
  end if;

  if coalesce(p_account_parent_named, false)
     and v_order.user_id is distinct from v_order.student_profile_id then
    raise exception 'account_parent_named_not_allowed' using errcode = 'WC131';
  end if;

  -- 학생 결제 주문은 학생이 넣은 계좌가 학생 명의다. 학부모가 넣은 계좌는 학부모 명의로 표시해 현금 환급으로만 처리한다(REV-02#1, REV-04).
  v_parent_named := coalesce(p_account_parent_named, false)
    or (v_order.user_id = v_order.student_profile_id
        and coalesce(v_row.parent_profile_id = auth.uid(), false));

  update public.refund_requests
     set refund_bank          = btrim(p_refund_bank),
         refund_account       = v_normalized_account,
         refund_holder        = btrim(p_refund_holder),
         account_parent_named = v_parent_named,
         refund_account_rejected_at = null
   where id = p_refund_request_id
  returning * into v_row;

  -- 관리자 메모는 브라우저로 나가지 않는다(REV-02-1#2).
  v_row.admin_memo := null;
  return v_row;
end;
$$;
