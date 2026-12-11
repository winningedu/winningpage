-- 토스가 고객이 넣은 환불 계좌를 거절하면(INVALID_REFUND_ACCOUNT_INFO) 그 신청의 계좌를 다시 받는다(REV-02-1#2).
-- 거절 시각은 재입력을 여는 표시이고 새 계좌가 들어오면 비운다. 거절 횟수는 줄지 않고 토스 멱등 키를 새로 만드는 데 쓴다
-- (같은 키로 다시 보내면 토스가 처음의 거절 응답을 15일 동안 돌려준다).

alter table public.refund_requests add column refund_account_rejected_at timestamptz;
alter table public.refund_requests add column refund_account_rejections integer not null default 0;

comment on column public.refund_requests.refund_account_rejected_at is '토스가 환불 계좌를 거절한 시각(complete-refund 가 남긴다). 값이 있으면 결제한 사람의 마이페이지에서 계좌를 다시 받는다. 새 계좌가 들어오면 비운다.';
comment on column public.refund_requests.refund_account_rejections is '토스가 환불 계좌를 거절한 횟수. 토스 취소 멱등 키에 붙인다.';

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

  return v_row;
end;
$$;

comment on function public.fn_set_system_refund_account(bigint, text, text, text, boolean) is '시스템 환불 신청(승인)이나 토스가 계좌를 거절한 신청에 환불계좌를 넣는다. 결제한 사람, 그 주문의 학부모, 환불 처리 edit 관리자만. 없음 WC026, 권한 WC027, 대상 아님 WC134, 세 칸 누락 WC058, 학부모 명의 표시 불가 WC131.';

revoke all on function public.fn_set_system_refund_account(bigint, text, text, text, boolean) from public, anon;
grant execute on function public.fn_set_system_refund_account(bigint, text, text, text, boolean) to authenticated, service_role;
