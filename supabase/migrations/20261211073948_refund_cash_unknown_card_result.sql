-- 카드 취소 결과를 모르는 신청의 현금 환급을 막는다(REV-01-2#7, 이중 지급 방지).
-- fn_start_cash_refund 의 직전 정의는 20261211070019_refund_cash_only_when_unavailable.sql 이다. 시그니처가 같아 create or replace 가 권한 부여를 그대로 둔다.
-- 보낸 금액(card_sent_amount)과 취소 응답(toss_cancel)이 현금 환급을 막는 값이 되어, 모든 신청에서 서버만 바꾸는 열에 더한다.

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

  -- 카드 취소를 보냈는데 결과를 모르거나(보낸 금액이 남음, 확정 거절은 비운다) 취소 응답이 있으면 돈이 이미 나갔을 수 있다.
  -- 아래의 어떤 사유가 있어도 현금 환급하지 않는다. 카드 환불을 다시 눌러 결과를 확정한다(REV-01-2#7).
  if v_row.card_sent_amount is not null or v_row.toss_cancel is not null then
    raise exception 'card_cancel_result_unknown' using errcode = 'WC167';
  end if;

  -- 현금 환급은 원 결제수단으로 돌려줄 수 없을 때만이다(REV-01-2#7). 고객 신청과 시스템 신청 모두 다음 중 하나여야 한다.
  -- 토스가 더는 취소할 수 없다고 답했다(card_cancel_refused_at), 토스가 환불 계좌를 거절한 적이 있다(refund_account_rejections, REV-02-1#2),
  -- 학부모 명의 계좌로 받는다(account_parent_named, REV-02#1), 결제 승인 키가 없어 결제사에 취소를 보낼 수 없다.
  if not v_row.account_parent_named
     and v_row.card_cancel_refused_at is null
     and v_row.refund_account_rejections = 0
     and coalesce(btrim(v_order.payment_key), '') <> '' then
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

comment on function public.fn_start_cash_refund(bigint, text, text, text) is '현금 환급 등록(REV-01-2#7). 원 결제수단으로 돌려줄 수 없는 신청만(WC132), 카드 취소 결과가 남지 않은 때만(WC167) 받는 계좌를 꼭 받고(WC058), 승인(또는 이전 처리중) 건만 현금처리중으로 넘기며 환불 방법 현금환급, 계좌, 시각, 처리자를 남긴다. 재견적 WC039, 누적 상한 WC037(완료와 현금처리중 합)을 먼저 본다. 이용권 회수와 주문 종결은 완료(fn_complete_cash_refund) 때 한다.';

create or replace function public.fn_refund_requests_guard_server_columns() returns trigger
  language plpgsql
  set search_path to ''
  as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.card_cancel_refused_at is distinct from old.card_cancel_refused_at
          or new.created_by_system is distinct from old.created_by_system
          or new.refund_account_rejections is distinct from old.refund_account_rejections
          or new.card_sent_amount is distinct from old.card_sent_amount
          or new.toss_cancel is distinct from old.toss_cancel
          or (old.created_by_system
              and ((new.status = 'cash_pending' and old.status is distinct from 'cash_pending')
                   or new.refund_method is distinct from old.refund_method
                   or new.transfer_proof is distinct from old.transfer_proof))) then
    raise exception 'refund_server_column_protected'
      using errcode = 'WC136',
            detail  = format('refund_request_id=%s', old.id);
  end if;
  return new;
end;
$$;

comment on function public.fn_refund_requests_guard_server_columns() is 'refund_requests.card_cancel_refused_at, created_by_system, refund_account_rejections, card_sent_amount, toss_cancel 은 서버만 바꾼다. 시스템 환불 신청의 현금처리중 전이, refund_method, transfer_proof 도 anon, authenticated 의 직접 UPDATE 는 WC136.';

create or replace trigger trg_refund_requests_guard_server_columns before update of card_cancel_refused_at, created_by_system, refund_account_rejections, card_sent_amount, status, refund_method, transfer_proof, toss_cancel on public.refund_requests for each row execute function public.fn_refund_requests_guard_server_columns();
