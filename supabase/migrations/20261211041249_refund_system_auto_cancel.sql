-- 자동 취소 실패 시스템 신청(REV-02#1, 소유자 결정 2026-12-07)
--
-- 1. 신청사유는 두 경우(카드 자동 취소 실패, 가상계좌 입금) 모두 "자동 취소 실패"다.
--    직전 정의(20261208070832_auto_cancel_refund_payer.sql)에서 reason 만 바꿨다. 이미 만든 행은 그대로 둔다.
-- 2. 학부모 명의 계좌로 받는 건은 시스템 신청도 결제사 취소가 아니라 현금 환급으로만 처리한다(REV-02#1, REV-01-2#7, #8).
--    fn_complete_refund(직전 정의 20261209063502_order_status_words_callers.sql)와
--    fn_start_cash_refund(직전 정의 20261209063133_refund_functions_admin_can.sql)에서 account_parent_named 조건만 바꿨다.
--    시그니처가 같아 create or replace 가 기존 권한 부여를 그대로 둔다.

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
    '자동 취소 실패',
    'approved',
    v_order.student_profile_id, v_order.parent_profile_id, v_order.user_id,
    'approved', now(), v_order.amount, 'v10',
    true
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) to service_role;

create or replace function public.fn_complete_refund("p_refund_request_id" bigint, "p_admin_memo" "text" DEFAULT NULL::"text") RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order_id         text;
  v_row              public.refund_requests;
  v_order            public.orders;
  v_completed_amount integer;
  v_revoke_result    jsonb;
  v_quote            record;
  v_method           text;
  v_restored         integer := 0;
  v_tz               text;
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

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  if not found then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  select * into v_order from public.orders where id = v_row.order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  if v_row.approval_status <> 'approved' then
    raise exception 'refund_not_approved_for_completion' using errcode = 'WC035';
  end if;

  -- 관리자 승인(approved), 이전 처리중(processing), 현금처리중(cash_pending)만 완료한다. 접수와 검토중은 관리자 승인 전이라 막고,
  -- 이미 완료된 건은 여기서 WC036 으로 걸려 두 번 완료되지 않는다(행 잠금 아래 판정).
  if v_row.status not in ('approved', 'processing', 'cash_pending') then
    raise exception 'refund_completion_not_processable'
      using errcode = 'WC036',
            detail  = format('refund_request_id=%s status=%s', p_refund_request_id, v_row.status);
  end if;

  -- 현금 환급은 송금 증빙이 있어야 완료한다(fn_complete_cash_refund 가 먼저 적는다).
  if v_row.status = 'cash_pending' and coalesce(btrim(v_row.transfer_proof), '') = '' then
    raise exception 'transfer_proof_required' using errcode = 'WC130';
  end if;

  -- 시스템이 만든 환불은 토스가 취소할 수 없다고 답했거나 학부모 명의 계좌로 받는 건이 아니면 현금 경로로 완료하지 못한다(fn_start_cash_refund 와 같은 WC132).
  -- 관리자 토큰의 직접 UPDATE 로 현금처리중과 송금 증빙을 채워도 여기서 막는다.
  if v_row.status = 'cash_pending'
     and v_row.created_by_system
     and not v_row.account_parent_named
     and v_row.card_cancel_refused_at is null then
    raise exception 'card_cancel_still_possible' using errcode = 'WC132';
  end if;

  -- 학부모 명의 계좌(account_parent_named)는 토스가 예금주 불일치로 돌려주지 못하므로 사람이 보내는 현금 환급으로만 마친다(REV-02#1, REV-04).
  -- 자동 취소 실패 시스템 신청도 같다. 현금처리중 건의 완료는 막지 않는다.
  if v_row.account_parent_named
     and v_row.status in ('approved', 'processing') then
    raise exception 'parent_named_account_cash_only' using errcode = 'WC156';
  end if;

  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이다(캐논 결정 2026-12-07). 정책 산정이나 매출조정으로 바뀐 금액은 받지 않는다.
  if v_row.created_by_system and v_row.amount <> v_order.amount then
    raise exception 'system_refund_amount_fixed'
      using errcode = 'WC135',
            detail  = format('refund_request_id=%s amount=%s orders.amount=%s', p_refund_request_id, v_row.amount, v_order.amount);
  end if;

  -- 재견적 가드(WC039) , 신청 이후 추가 이용이 생겨 산정액이 줄었으면
  -- 거부한다. 금액이 바뀌면 신청자에게 다시 동의를 받아야 하므로 조용히
  -- 깎지 않는다. 신청 시점과 같은 조건(대상 항목, 회사 귀책)으로 재현한다.
  --
  -- terms_version='v9' 행은 이 비교를 건너뛴다(§3-4) , Ver9 산식(100원
  -- 내림)으로 확정, 동의된 금액을 v10 산식과 비교하면 만료 규칙(expired
  -- 0원) 등으로 정당한 완료까지 막힌다. WC037 누적 상한은 그대로 지킨다.
  -- 시스템이 만든 늦은 승인 환불(created_by_system)은 닫힌(canceled) 주문의 결제 전액이라 재견적하지 않는다. fn_refund_quote 는 paid 가 아닌 주문에 WC006 을 던진다.
  if v_row.terms_version <> 'v9' and not v_row.created_by_system then
    select * into v_quote
      from public.fn_refund_quote(v_row.order_id, v_row.order_item_ids,
                                  v_row.company_fault, now());
    -- 현금처리중 건은 fn_start_cash_refund 가 넘길 때 이미 재견적을 확인했고 돈이 사람 손으로 나간 뒤라 다시 막지 않는다.
    if v_quote.refund_amount < v_row.amount and v_row.status <> 'cash_pending' then
      raise exception 'refund_quote_changed'
        using errcode = 'WC039',
              detail  = format('refund_request_id=%s requested_amount=%s current_quote=%s , 신청 이후 추가 이용이 발생했다. 반려 후 재신청을 받을 것.',
                               p_refund_request_id, v_row.amount, v_quote.refund_amount);
    end if;
  end if;

  select coalesce(sum(r.amount), 0) into v_completed_amount
    from public.refund_requests r
   where r.order_id = v_row.order_id
     and r.status in ('completed', 'cash_pending')
     and r.id <> p_refund_request_id;

  -- 수동처리 환불(manual_refunds)도 같은 주문의 환불 누적에 든다. 처리 중 예약도 센다.
  select v_completed_amount + coalesce(sum(m.amount), 0) into v_completed_amount
    from public.manual_refunds m
   where m.order_id = v_row.order_id
     and m.status in ('processing', 'completed', 'cash_pending');

  if v_completed_amount + v_row.amount > v_order.amount then
    raise exception 'refund_amount_exceeds_paid'
      using errcode = 'WC037',
            detail  = format('order_id=%s completed_amount=%s this_amount=%s orders.amount=%s',
                             v_row.order_id, v_completed_amount, v_row.amount, v_order.amount);
  end if;

  -- 환불방법 확정(QA 273, 275, 20260831081100 원문).
  v_method := case
    when coalesce(btrim(v_row.refund_bank), '') <> '' then '계좌이체'
    else '카드취소'
  end;

  perform set_config('winning.refund_completing', p_refund_request_id::text, true);

  update public.refund_requests
     set status        = 'completed',
         admin_memo    = coalesce(p_admin_memo, admin_memo),
         completed_at  = coalesce(completed_at, now()),
         processed_by  = coalesce(processed_by, auth.uid()),
         refund_method = coalesce(refund_method, v_method)
   where id = p_refund_request_id
  returning * into v_row;

  -- 부분해지면 대상 라인만 회수한다(제33조의2 ② , 잔여 구성서비스 존속 ⑧).
  -- 시스템 환불의 늦은 결제는 이용권을 준 적이 없어(웹훅이 부여하지 않는다) 회수하지 않는다.
  if not v_row.created_by_system then
    v_revoke_result := public.fn_revoke_program_access_for_order(
      v_row.order_id, v_order.user_id, 'refunded', 'refund_completed',
      v_row.order_item_ids);
  end if;

  -- 주문 종결은 상태 말 함수(fn_order_status_words)가 환불완료라고 할 때만이다(REV-01#12). 부분환불 주문은
  -- 'paid' 로 남고, "일부 환불" 표시는 화면이 완료 누적액으로 파생한다
  -- (§2-11 , orders_status_check 에 새 상태를 만들지 않는다).
  -- 시스템 환불의 주문은 반려, 대체로 이미 canceled 다. orders_approval_before_payment_check 가 미승인 주문의 refunded 를 막으므로 상태를 두고 끝낸다.
  if not v_row.created_by_system
     and (select s.status_word from public.fn_order_status_words(v_row.order_id) s) = '환불완료' then
    update public.orders
       set status = 'refunded'
     where id = v_row.order_id;
  end if;

  -- 전부 청약철회 쿠폰 복원(제33조의3 ⑤) , v10 재견적이 조건 충족을
  -- 판정했고, 쿠폰 자체가 아직 유효기간 안일 때만 사용 이력을 무효화해
  -- 되살린다(coupon_redemptions.voided_at , fn_coupon_is_redeemed 가 보는
  -- 단일 축). 유효기간이 지난 쿠폰은 복원해도 쓸 수 없으므로 건드리지
  -- 않는다(⑤ 단서).
  -- v9 행은 v_quote 가 애초에 실행되지 않으므로(WC039 우회) 바깥 if 로
  -- 먼저 갈라 미할당 record 필드 접근을 원천 차단한다.
  if v_row.terms_version <> 'v9' and not v_row.created_by_system then
    if coalesce(v_quote.coupon_restore, false) then
      -- 쿠폰 유효기간 판정의 "오늘"은 주문자(쿠폰 사용자)의 현지 날짜다. 프로필이
      -- 없으면 시간대를 채우지 않고 예외로 막는다.
      select p.time_zone into v_tz from public.profiles p where p.id = v_order.user_id;
      if not found then
        raise exception 'profile_not_found' using errcode = 'P0002';
      end if;

      with restored as (
        update public.coupon_redemptions cr
           set voided_at   = now(),
               void_reason = 'refund_withdrawal_full'
          from public.coupons c
         where c.id = cr.coupon_id
           and cr.order_id = v_row.order_id
           and cr.voided_at is null
           and (c.valid_until is null
                or c.valid_until >= public.fn_local_date(now(), v_tz))
        returning cr.id
      )
      select count(*) into v_restored from restored;

      if v_restored > 0 then
        update public.refund_requests
           set coupon_restored_at = now()
         where id = p_refund_request_id
        returning * into v_row;
      end if;
    end if;
  end if;

  return v_row;
end;
$$;

create or replace function public.fn_start_cash_refund("p_refund_request_id" bigint) RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order_id         text;
  v_row              public.refund_requests;
  v_order            public.orders;
  v_quote            record;
  v_settled_amount   integer;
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
    if v_quote.refund_amount < v_row.amount then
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
         processed_by    = coalesce(processed_by, auth.uid())
   where id = p_refund_request_id
  returning * into v_row;

  return v_row;
end;
$$;
