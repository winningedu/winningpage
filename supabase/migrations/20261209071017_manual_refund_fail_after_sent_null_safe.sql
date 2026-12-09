-- 보냄 표시만 있는 줄(last_toss_reply 가 {"status": null, "sent_at": ...})에서 v_status 가 null 이면 'not (...)' 이 NULL 이 되어 검사를 건너뛰고 실패로 닫히던 오류를 고친다(20261209070438 의 후속).
-- status 가 null 이거나 확정된 4xx 가 아니면 모두 WC158 로 막는다. 보낸 적이 없는 줄(last_toss_reply 가 null)만 그대로 닫는다. 시그니처가 같아 권한 부여는 그대로다.

create or replace function public.fn_manual_refund_fail_after_lookup(p_window_key text) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id   text;
  v_row        public.manual_refunds;
  v_status     integer;
  v_reply_code text;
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

  if v_row.last_toss_reply is not null then
    if jsonb_typeof(v_row.last_toss_reply -> 'status') = 'number' then
      v_status := (v_row.last_toss_reply ->> 'status')::integer;
    end if;
    v_reply_code := v_row.last_toss_reply ->> 'code';

    if v_status is null or not (v_status between 400 and 499
            and v_status not in (408, 429)
            and coalesce(v_reply_code, '') not in ('IDEMPOTENT_REQUEST_PROCESSING', 'ALREADY_PROCESSING_REQUEST', 'ALREADY_REFUNDING_PAYMENT', 'PROVIDER_ERROR')) then
      raise exception '결제사가 아직 처리 중입니다. 잠시 뒤 다시 확인해 주세요.'
        using errcode = 'WC158',
              detail  = format('window_key=%s status=%s code=%s', p_window_key, v_status, v_reply_code);
    end if;
  end if;

  update public.manual_refunds
     set status = 'failed'
   where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.fn_manual_refund_fail_after_lookup(text) is '결제사 조회로 꼬리표가 붙은 취소가 없음을 확인한 뒤에만 API 가 부르는 실패로 닫기(REV-01#17). 보낸 적이 없거나(last_toss_reply null) 마지막 답이 확정된 4xx(다시 시도할 상태와 처리 중 코드 제외)일 때만 닫는다. 보냄 표시만 있거나 5xx, 다시 시도할 상태, 처리 중 코드면 WC158. 닫으면 처리 중으로 빠졌던 금액이 최대 환불 금액에 돌아온다. 환불 처리 권한(edit)이 필요하다.';
