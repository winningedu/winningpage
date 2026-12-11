-- 현금 환급은 받는 계좌(은행, 계좌번호, 예금주)를 꼭 받아 환불 처리 대장 줄에 남긴다(REV-01-2#7, REV-04#8).
-- fn_start_cash_refund(직전 정의 20261211062308_refund_amount_adjust.sql)에 계좌 인자와 필수 검사를 더했다.
-- 인자가 늘어 옛 함수를 지우고 다시 만든다. 학부모 명의 표시(account_parent_named)는 바꾸지 않아 통화 확인 줄이 남는다(REV-02#1).

drop function public.fn_start_cash_refund(bigint);

create or replace function public.fn_start_cash_refund(p_refund_request_id bigint, p_refund_bank text, p_refund_account text, p_refund_holder text) RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order_id         text;
  v_row              public.refund_requests;
  v_order            public.orders;
  v_quote            record;
  v_settled_amount   integer;
  v_account          text := regexp_replace(p_refund_account, '[^0-9]', '', 'g');
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select r.order_id into v_order_id
    from public.refund_requests r
   where r.id = p_refund_request_id;
  if v_order_id is null then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  -- 현금 환급은 받는 계좌를 꼭 받는다(REV-01-2#7).
  if coalesce(btrim(p_refund_bank), '') = ''
     or coalesce(v_account, '') = ''
     or coalesce(btrim(p_refund_holder), '') = '' then
    raise exception 'refund_account_required_for_cash' using errcode = 'WC058';
  end if;

  -- 락 순서는 fn_complete_refund 와 같다: advisory(주문), 신청 행, 주문 행.
  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  select * into v_order from public.orders where id = v_row.order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  if v_row.approval_status <> 'approved' then
    raise exception 'refund_not_approved_for_completion' using errcode = 'WC035';
  end if;

  if v_row.status not in ('approved', 'processing') then
    raise exception 'refund_completion_not_processable'
      using errcode = 'WC036',
            detail  = format('refund_request_id=%s status=%s', p_refund_request_id, v_row.status);
  end if;

  -- 시스템이 만든 늦은 승인 환불은 결제수단(카드, 간편결제, 계좌이체, 가상계좌)과 상관없이 토스 취소로 돌려준다. 가상계좌는 학부모가 넣은
  -- 환불계좌로 토스가 돌려준다(REV-01-2#7). 현금 환급은 토스가 더는 취소할 수 없다고 답한 건(card_cancel_refused_at, complete-refund 가 남긴다)과
  -- 학부모 명의 계좌로 받는 건(account_parent_named)만이다(REV-02#1, 카드가맹점 표준약관 제5조 ⑦, 사용자 결정 2026-12-07).
  if v_row.created_by_system
     and not v_row.account_parent_named
     and v_row.card_cancel_refused_at is null then
    raise exception 'card_cancel_still_possible' using errcode = 'WC132';
  end if;

  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이다(캐논 결정 2026-12-07). 정책 산정이나 매출조정으로 바뀐 금액은 받지 않는다.
  if v_row.created_by_system and v_row.amount <> v_order.amount then
    raise exception 'system_refund_amount_fixed'
      using errcode = 'WC135',
            detail  = format('refund_request_id=%s amount=%s orders.amount=%s', p_refund_request_id, v_row.amount, v_order.amount);
  end if;

  -- 돈이 사람 손으로 나가기 전에 fn_complete_refund 와 같은 재견적(WC039)과 누적 상한(WC037)을 본다.
  if v_row.terms_version <> 'v9' and not v_row.created_by_system then
    select * into v_quote
      from public.fn_refund_quote(v_row.order_id, v_row.order_item_ids,
                                  v_row.company_fault, now());
    if v_quote.refund_amount < v_row.amount and v_row.adjust_reason is null then
      raise exception 'refund_quote_changed'
        using errcode = 'WC039',
              detail  = format('refund_request_id=%s requested_amount=%s current_quote=%s',
                               p_refund_request_id, v_row.amount, v_quote.refund_amount);
    end if;
  end if;

  select coalesce(sum(r.amount), 0) into v_settled_amount
    from public.refund_requests r
   where r.order_id = v_row.order_id
     and r.status in ('completed', 'cash_pending')
     and r.id <> p_refund_request_id;

  -- 수동처리 환불(manual_refunds)도 같은 주문의 환불 누적에 든다. 처리 중 예약도 센다.
  select v_settled_amount + coalesce(sum(m.amount), 0) into v_settled_amount
    from public.manual_refunds m
   where m.order_id = v_row.order_id
     and m.status in ('processing', 'completed', 'cash_pending');

  if v_settled_amount + v_row.amount > v_order.amount then
    raise exception 'refund_amount_exceeds_paid'
      using errcode = 'WC037',
            detail  = format('order_id=%s settled_amount=%s this_amount=%s orders.amount=%s',
                             v_row.order_id, v_settled_amount, v_row.amount, v_order.amount);
  end if;

  update public.refund_requests
     set status          = 'cash_pending',
         refund_method   = '현금환급',
         cash_pending_at = now(),
         processed_by    = coalesce(processed_by, auth.uid()),
         refund_bank     = btrim(p_refund_bank),
         refund_account  = v_account,
         refund_holder   = btrim(p_refund_holder)
   where id = p_refund_request_id
  returning * into v_row;

  return v_row;
end;
$$;

comment on function public.fn_start_cash_refund(bigint, text, text, text) is '현금 환급 등록(REV-01-2#7). 받는 계좌를 꼭 받고(WC058), 승인(또는 이전 처리중) 건만 현금처리중으로 넘기며 환불 방법 현금환급, 계좌, 시각, 처리자를 남긴다. 재견적 WC039, 누적 상한 WC037(완료와 현금처리중 합)을 먼저 본다. 이용권 회수와 주문 종결은 완료(fn_complete_cash_refund) 때 한다.';
revoke all on function public.fn_start_cash_refund(bigint, text, text, text) from public, anon;
grant execute on function public.fn_start_cash_refund(bigint, text, text, text) to authenticated;
