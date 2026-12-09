-- 처리 중으로 남은 수동처리 줄(REV-01#17, 소유자 결정 2026-12-09)을 다시 시도하거나 실패로 닫는 DB 함수.
-- 처리 중인 동안 그 금액은 최대 환불 금액(fn_refund_max_amount)과 환불 누적(fn_refund_completed_amount)에서 이미 빠진다(20261208065601, 20261208065629). 실패로 닫으면 빠졌던 금액이 돌아온다.
-- last_toss_reply 는 그 줄이 마지막으로 받은 결제사 답(HTTP 상태, code, message)이다. 지금까지 줄에는 확정 때 toss_cancel 만 저장했고 실패 답은 남지 않아 칸을 더한다.
-- fn_manual_refund_record_reply: API 가 결제사 취소 요청의 답을 받을 때마다 처리 중 줄에 남긴다.
-- fn_manual_refund_resume: 저장된 처리 중 줄(금액, 종류, 방법, 사유, 요청일, 환불 계좌, 항목, 창 키)을 돌려줘 API 가 같은 창 키로 결제사에 다시 요청하게 한다.
-- fn_manual_refund_fail_after_lookup: API 가 결제사 조회로 꼬리표가 붙은 취소가 없음을 확인한 뒤에만 부른다. 마지막 결제사 답이 처리 중 계열(IDEMPOTENT_REQUEST_PROCESSING, ALREADY_PROCESSING_REQUEST, ALREADY_REFUNDING_PAYMENT, PROVIDER_ERROR)이면 닫지 않는다(WC158).
-- 세 함수 모두 환불 처리 권한(fn_admin_can('refundRequests', 'edit'))을 본다. 락 순서는 fn_manual_refund_fail 과 같다: advisory(주문), 줄 행.
-- 오류 코드: WC153 줄 없음, WC154 처리할 수 없는 상태, WC158 결제사가 아직 처리 중.

alter table public.manual_refunds add column last_toss_reply jsonb;

comment on column public.manual_refunds.last_toss_reply is '처리 중 줄이 마지막으로 받은 결제사 답(HTTP 상태, code, message). 실패로 닫기 전에 결제사가 아직 처리 중인지 보는 데 쓴다. 확정 때 저장하는 toss_cancel 과 다르다.';

create or replace function public.fn_manual_refund_record_reply(p_window_key text, p_reply jsonb) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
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

  if v_row.status <> 'processing' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('window_key=%s status=%s', p_window_key, v_row.status);
  end if;

  update public.manual_refunds
     set last_toss_reply = p_reply
   where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.fn_manual_refund_record_reply(text, jsonb) is '처리 중 수동처리 줄에 마지막 결제사 답을 남긴다(REV-01#17). 환불 처리 권한(edit)이 필요하다. 처리 중이 아닌 줄은 WC154.';

revoke all on function public.fn_manual_refund_record_reply(text, jsonb) from public;
revoke all on function public.fn_manual_refund_record_reply(text, jsonb) from anon;
grant execute on function public.fn_manual_refund_record_reply(text, jsonb) to authenticated;

create or replace function public.fn_manual_refund_resume(p_window_key text) returns public.manual_refunds
  language plpgsql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_row public.manual_refunds;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select * into v_row from public.manual_refunds where window_key = p_window_key;
  if not found then
    raise exception 'manual_refund_not_found' using errcode = 'WC153';
  end if;

  if v_row.status <> 'processing' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('window_key=%s status=%s', p_window_key, v_row.status);
  end if;

  return v_row;
end;
$$;

comment on function public.fn_manual_refund_resume(text) is '다시 시도에 쓰는 저장된 처리 중 수동처리 줄(REV-01#17). 환불 처리 권한(edit)이 필요하다. 처리 중이 아니면 WC154, 없으면 WC153.';

revoke all on function public.fn_manual_refund_resume(text) from public;
revoke all on function public.fn_manual_refund_resume(text) from anon;
grant execute on function public.fn_manual_refund_resume(text) to authenticated;

create or replace function public.fn_manual_refund_fail_after_lookup(p_window_key text) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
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

  if (v_row.last_toss_reply ->> 'code') in ('IDEMPOTENT_REQUEST_PROCESSING', 'ALREADY_PROCESSING_REQUEST', 'ALREADY_REFUNDING_PAYMENT', 'PROVIDER_ERROR') then
    raise exception '결제사가 아직 처리 중입니다. 잠시 뒤 다시 확인해 주세요.'
      using errcode = 'WC158',
            detail  = format('window_key=%s code=%s', p_window_key, v_row.last_toss_reply ->> 'code');
  end if;

  update public.manual_refunds
     set status = 'failed'
   where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.fn_manual_refund_fail_after_lookup(text) is '결제사 조회로 꼬리표가 붙은 취소가 없음을 확인한 뒤에만 API 가 부르는 실패로 닫기(REV-01#17). 마지막 결제사 답이 처리 중 계열이면 WC158 로 닫지 않는다. 닫으면 처리 중으로 빠졌던 금액이 최대 환불 금액에 돌아온다. 환불 처리 권한(edit)이 필요하다.';

revoke all on function public.fn_manual_refund_fail_after_lookup(text) from public;
revoke all on function public.fn_manual_refund_fail_after_lookup(text) from anon;
grant execute on function public.fn_manual_refund_fail_after_lookup(text) to authenticated;
