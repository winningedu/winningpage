-- 닫힌 주문에 들어온 가상계좌 입금을 돌려줄 시스템 환불 신청(fn_open_auto_cancel_refund, 계좌 없음)에 학부모가 마이페이지에서 환불계좌를 넣는다(사용자 결정 2026-12-07).
-- 토스는 입금 뒤 취소에 환불계좌를 요구한다. 계좌가 들어오면 관리자가 환불처리(complete-refund 또는 학부모 명의 계좌면 현금 환급)로 마친다.
-- 규칙은 fn_respond_refund 와 같다: 세 칸 필수(WC058), 계좌번호는 숫자만, 학부모 명의 계좌 표시는 학생이 결제한 가상계좌 주문에만(WC131).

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

  if v_row.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_refund_parent' using errcode = 'WC027';
  end if;

  -- 관리자가 처리하기 전(승인)인 시스템 신청만 계좌를 받는다. 토스 취소가 기록된(toss_cancel) 신청은 돈이 이미 움직였을 수 있어 바꾸지 않는다.
  if not v_row.created_by_system
     or v_row.status <> 'approved'
     or v_row.toss_cancel is not null then
    raise exception 'refund_account_not_settable' using errcode = 'WC134';
  end if;

  select * into v_order from public.orders where id = v_row.order_id;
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

  update public.refund_requests
     set refund_bank          = btrim(p_refund_bank),
         refund_account       = v_normalized_account,
         refund_holder        = btrim(p_refund_holder),
         account_parent_named = coalesce(p_account_parent_named, false)
   where id = p_refund_request_id
  returning * into v_row;

  return v_row;
end;
$$;

alter function public.fn_set_system_refund_account(bigint, text, text, text, boolean) owner to postgres;

comment on function public.fn_set_system_refund_account(bigint, text, text, text, boolean) is '학부모가 시스템 환불 신청(닫힌 주문의 가상계좌 입금, 승인 상태)에 환불계좌를 넣는다. 없음 WC026, 다른 사람 WC027, 시스템 승인 신청이 아니거나 토스 취소가 기록됐거나 가상계좌 주문이 아니면 WC134, 세 칸 누락 WC058, 학부모 명의 표시 불가 WC131.';

revoke all on function public.fn_set_system_refund_account(bigint, text, text, text, boolean) from public, anon;
grant execute on function public.fn_set_system_refund_account(bigint, text, text, text, boolean) to authenticated, service_role;
