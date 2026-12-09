-- 환불 처리 함수들의 관리자 확인을 환불 처리 권한(REV-01#19, fn_admin_can('refundRequests', 'edit'))으로 맞춘다. 라우트 가드와 같은 기준이며 is_admin 만으로는 열지 않는다.
-- 함수마다 직전(최신) 정의를 그대로 옮기고 확인 한 줄만 바꾼다. 시그니처가 같아 create or replace 가 기존 권한 부여를 그대로 둔다.
-- fn_refund_quote 는 사용자 경로라 바꾸지 않는다. fn_manual_refund_reserve, fn_manual_refund_context 는 앞선 마이그레이션에서 바꿨다.

-- fn_admin_requote_refund: 직전 정의 20261207050908_auto_cancel_refund.sql
create or replace function public.fn_admin_requote_refund("p_refund_request_id" bigint, "p_company_fault" boolean) RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order_id text;
  v_row      public.refund_requests;
  v_quote    record;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  -- 락 순서는 fn_complete_refund 와 동일하게 advisory(주문) to 행 FOR UPDATE.
  -- 역순으로 잡으면 완료 RPC 와 데드락 쌍이 된다.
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

  if v_row.approval_status <> 'approved' then
    raise exception 'refund_not_approved_for_completion' using errcode = 'WC035';
  end if;

  if v_row.status not in ('requested', 'reviewing', 'approved', 'processing') then
    raise exception 'refund_completion_not_processable'
      using errcode = 'WC036',
            detail  = format('refund_request_id=%s status=%s', p_refund_request_id, v_row.status);
  end if;

  -- 시스템이 만든 늦은 승인 환불은 늘 결제 전액이라 재산정하지 않는다(캐논 결정 2026-12-07).
  if v_row.created_by_system then
    raise exception 'system_refund_amount_fixed' using errcode = 'WC135';
  end if;

  -- Ver9 행은 재산정 금지(§3-4) , 신청 시점 약관으로 확정된 금액이다.
  if v_row.terms_version = 'v9' then
    raise exception 'refund_requote_terms_v9'
      using errcode = 'WC062',
            detail  = format('refund_request_id=%s , v9 산정 건은 재산정하지 않는다(§3-4)', p_refund_request_id);
  end if;

  select * into v_quote
    from public.fn_refund_quote(v_row.order_id, v_row.order_item_ids,
                                p_company_fault, now());

  -- 감액은 어드민 단독 갱신 불가 , 신청자가 동의한 금액보다 줄어드는
  -- 변경은 재동의(반려 후 재신청)가 필요하다(§2-9 권장: 증액만 허용).
  if v_quote.refund_amount < v_row.amount then
    raise exception 'refund_requote_decrease'
      using errcode = 'WC063',
            detail  = format('refund_request_id=%s current=%s requote=%s , 감액 재산정은 반려 후 재신청으로 처리할 것',
                             p_refund_request_id, v_row.amount, v_quote.refund_amount);
  end if;

  update public.refund_requests
     set company_fault        = p_company_fault,
         amount               = v_quote.refund_amount,
         gross_amount         = v_quote.gross_amount,
         policy_code          = v_quote.policy_code,
         needs_review         = v_quote.needs_review,
         within_withdrawal    = v_quote.within_withdrawal,
         bundle_return_amount = v_quote.bundle_return_amount,
         quote                = v_quote.lines
   where id = p_refund_request_id
  returning * into v_row;

  return v_row;
end;
$$;

-- fn_complete_refund: 직전 정의 20261208070804_refund_parent_named_card_guard.sql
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

  -- 시스템이 만든 환불은 토스가 취소할 수 없다고 답하기 전에는 현금 경로로 완료하지 못한다(fn_start_cash_refund 와 같은 WC132).
  -- 관리자 토큰의 직접 UPDATE 로 현금처리중과 송금 증빙을 채워도 여기서 막는다.
  if v_row.status = 'cash_pending'
     and v_row.created_by_system
     and v_row.card_cancel_refused_at is null then
    raise exception 'card_cancel_still_possible' using errcode = 'WC132';
  end if;

  -- 학부모 명의 계좌(account_parent_named)는 토스가 예금주 불일치로 돌려주지 못하므로 사람이 보내는 현금 환급으로만 마친다(REV-02#1, REV-04).
  -- 시스템이 만든 환불은 이 가드 밖이다(토스 취소가 먼저고 거절된 뒤에만 현금, WC132). 현금처리중 건의 완료는 막지 않는다.
  if v_row.account_parent_named
     and not v_row.created_by_system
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

  -- 주문 종결은 살아있는 부여가 0이 됐을 때만(§3-2). 부분환불 주문은
  -- 'paid' 로 남고, "일부 환불" 표시는 화면이 완료 누적액으로 파생한다
  -- (§2-11 , orders_status_check 에 새 상태를 만들지 않는다).
  -- 시스템 환불의 주문은 반려, 대체로 이미 canceled 다. orders_approval_before_payment_check 가 미승인 주문의 refunded 를 막으므로 상태를 두고 끝낸다.
  if not v_row.created_by_system and not exists (
    select 1 from public.program_access_grants g
     where g.order_id = v_row.order_id and g.revoked_at is null
  ) then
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

-- fn_admin_transition_refund: 직전 정의 20261208070641_student_refund_reject.sql
create or replace function public.fn_admin_transition_refund("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text" DEFAULT NULL::"text") RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_row    public.refund_requests;
  v_order  public.orders;
  v_from   text;
  v_to     text;
  v_reason text;
  v_student_waiting boolean;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  v_from := case p_action
    when 'start_review' then 'requested'
    when 'approve' then 'reviewing'
    when 'reject' then 'reviewing'
  end;
  v_to := case p_action
    when 'start_review' then 'reviewing'
    when 'approve' then 'approved'
    when 'reject' then 'rejected'
  end;
  if v_to is null then
    raise exception 'refund_transition_unknown' using errcode = '22023';
  end if;

  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  if not found then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  select * into v_order from public.orders where id = v_row.order_id;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  -- 학생이 결제한 주문의 7일 안 청약철회 신청이 학부모 승인을 기다리는 동안은 접수 상태에서도 승인 없이 반려할 수 있다(REV-02#5, REV-01-2#10).
  -- 학부모 승인 축(approval_status)은 그대로 requested 라 refund_requests_approval_before_processing_check 와 반려 짝 제약을 지킨다.
  -- 반려 뒤에는 status 가 rejected 라 fn_respond_refund 가 학부모 응답을 막고, 열린 신청 판정(상태 목록)에서도 빠진다.
  v_student_waiting := p_action = 'reject'
    and v_row.status = 'requested'
    and v_row.approval_status = 'requested'
    and v_row.requested_by = v_row.student_profile_id
    and coalesce(v_row.within_withdrawal, false)
    and v_order.user_id = v_order.student_profile_id;

  -- 지금 상태가 출발 상태일 때만 바꾼다. 행 잠금 아래 판정이라 두 관리자가 동시에 눌러도 한 번만 바뀐다.
  if v_row.status <> v_from and not v_student_waiting then
    raise exception 'refund_transition_not_allowed'
      using errcode = 'WC036',
            detail  = format('refund_request_id=%s status=%s action=%s', p_refund_request_id, v_row.status, p_action);
  end if;

  -- 학생 신청은 학부모 승인이 먼저다(refund_requests_approval_before_processing_check 와 같은 축).
  if p_action = 'approve' and v_row.approval_status <> 'approved' then
    raise exception 'refund_not_approved_by_parent' using errcode = 'WC035';
  end if;

  if p_action = 'reject' then
    v_reason := coalesce(nullif(btrim(p_reason), ''), '사유 미입력');
  end if;

  update public.refund_requests
     set status        = v_to,
         reject_reason = case when v_to = 'rejected' then v_reason else reject_reason end
   where id = p_refund_request_id
  returning * into v_row;

  return v_row;
end;
$$;

-- fn_start_cash_refund: 직전 정의 20261208065629_refund_cap_counts_manual.sql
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
  -- 환불계좌로 토스가 돌려준다(REV-01-2#7). 토스가 더는 취소할 수 없다고 답한 건(card_cancel_refused_at, complete-refund 가 남긴다)만
  -- 현금 환급한다(카드가맹점 표준약관 제5조 ⑦, 사용자 결정 2026-12-07).
  if v_row.created_by_system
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

-- fn_complete_cash_refund: 직전 정의 20261204100139_refund_admin_states.sql
create or replace function public.fn_complete_cash_refund("p_refund_request_id" bigint, "p_transfer_proof" "text") RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order_id text;
  v_row      public.refund_requests;
  v_proof    text := nullif(btrim(p_transfer_proof), '');
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if v_proof is null then
    raise exception 'transfer_proof_required' using errcode = 'WC130';
  end if;

  select r.order_id into v_order_id
    from public.refund_requests r
   where r.id = p_refund_request_id;
  if v_order_id is null then
    raise exception 'refund_request_not_found' using errcode = 'WC026';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.refund_requests where id = p_refund_request_id for update;
  if v_row.status <> 'cash_pending' then
    raise exception 'refund_completion_not_processable'
      using errcode = 'WC036',
            detail  = format('refund_request_id=%s status=%s', p_refund_request_id, v_row.status);
  end if;

  update public.refund_requests
     set transfer_proof = v_proof
   where id = p_refund_request_id;

  -- 완료 기록, 이용권 회수, 주문 종결, 쿠폰 복원은 완료 정본 함수 하나가 한다(같은 트랜잭션).
  return public.fn_complete_refund(p_refund_request_id, null);
end;
$$;

-- fn_manual_refund_finalize: 직전 정의 20261208070342_manual_refund_finalize.sql
create or replace function public.fn_manual_refund_finalize(p_window_key text, p_toss_cancel jsonb) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
  v_order    public.orders;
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
  select * into v_order from public.orders where id = v_row.order_id for update;

  if v_row.status = 'completed' then
    return v_row;
  end if;

  if v_row.status <> 'processing' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('window_key=%s status=%s', p_window_key, v_row.status);
  end if;

  update public.manual_refunds
     set status = 'completed',
         completed_at = now(),
         toss_cancel = p_toss_cancel
   where id = v_row.id
  returning * into v_row;

  perform public.fn_manual_refund_apply_completion(v_row.order_id, v_order.user_id, v_row.order_item_ids);

  return v_row;
end;
$$;

-- fn_manual_refund_fail: 직전 정의 20261208070408_manual_refund_fail.sql
create or replace function public.fn_manual_refund_fail(p_window_key text) returns public.manual_refunds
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

  update public.manual_refunds
     set status = 'failed'
   where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- fn_manual_refund_complete_cash: 직전 정의 20261208070427_manual_refund_complete_cash.sql
create or replace function public.fn_manual_refund_complete_cash(p_manual_refund_id bigint, p_transfer_proof text) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order_id text;
  v_row      public.manual_refunds;
  v_order    public.orders;
  v_proof    text := nullif(btrim(p_transfer_proof), '');
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if v_proof is null then
    raise exception 'transfer_proof_required' using errcode = 'WC130';
  end if;

  select m.order_id into v_order_id
    from public.manual_refunds m
   where m.id = p_manual_refund_id;
  if v_order_id is null then
    raise exception 'manual_refund_not_found' using errcode = 'WC153';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_order_id, 100));

  select * into v_row from public.manual_refunds where id = p_manual_refund_id for update;
  select * into v_order from public.orders where id = v_row.order_id for update;

  if v_row.status <> 'cash_pending' then
    raise exception 'manual_refund_not_processable'
      using errcode = 'WC154',
            detail  = format('manual_refund_id=%s status=%s', p_manual_refund_id, v_row.status);
  end if;

  update public.manual_refunds
     set status = 'completed',
         completed_at = now(),
         transfer_proof = v_proof
   where id = p_manual_refund_id
  returning * into v_row;

  perform public.fn_manual_refund_apply_completion(v_row.order_id, v_order.user_id, v_row.order_item_ids);

  return v_row;
end;
$$;
