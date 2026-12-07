-- 늦은 승인 자동 취소가 토스로 나가기 전에 취소해도 되는지 주문 잠금 아래에서 판정한다.
-- 첫 자동 취소가 실패해 시스템 환불 신청이 열렸고 그 뒤 토스 거절 기록, 현금 환급, 토스 취소 기록 중 하나가 생겼다면
-- 웹훅 재전송이나 결제 승인 재시도가 토스 취소를 다시 보내 카드와 현금으로 두 번 돌려주면 안 된다.
create or replace function public.fn_late_cancel_blocked(p_order_id text) returns boolean
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  return exists (
    select 1
      from public.refund_requests r
     where r.order_id = p_order_id
       and r.created_by_system
       and (r.card_cancel_refused_at is not null
            or r.status in ('cash_pending', 'completed')
            or r.toss_cancel is not null)
  );
end;
$$;

alter function public.fn_late_cancel_blocked(text) owner to postgres;

comment on function public.fn_late_cancel_blocked(text) is '늦은 승인 자동 취소 전 판정. 시스템 환불 신청이 토스 거절, 현금 처리, 완료, 토스 취소 기록 중 하나라도 있으면 true(토스 취소를 내보내지 않는다). 주문 advisory 잠금 아래에서 읽는다.';

revoke all on function public.fn_late_cancel_blocked(text) from public, anon, authenticated;
grant execute on function public.fn_late_cancel_blocked(text) to service_role;

-- fn_complete_refund 를 직전 정의에 가드 하나만 더해 다시 만든다(현금처리중 시스템 환불의 토스 우선, WC132). 소유자와 권한은 그대로다.
CREATE OR REPLACE FUNCTION "public"."fn_complete_refund"("p_refund_request_id" bigint, "p_admin_memo" "text" DEFAULT NULL::"text") RETURNS "public"."refund_requests"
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
  if not public.is_admin() then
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

-- 서버 전용 컬럼 가드를 넓힌다(WC136). 시스템이 만든 환불 신청은 관리자 토큰의 직접 UPDATE(RLS refund_requests_admin_update_all)로
-- 현금처리중으로 넘기거나 환불 방법, 송금 증빙, 토스 취소 기록을 바꾸지 못한다. 현금 환급은 fn_start_cash_refund 와 fn_complete_cash_refund 가 한다.
-- 정당한 경로는 모두 이 가드를 지난다: 위 두 함수와 fn_complete_refund 는 SECURITY DEFINER 라 current_user 가 소유자이고,
-- complete-refund 의 toss_cancel 과 카드 취소 불가 저장은 service_role 이다. 그래서 별도 트랜잭션 설정 없이 current_user 로 가른다.
create or replace function public.fn_refund_requests_guard_server_columns() returns trigger
  language plpgsql
  set search_path to ''
  as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.card_cancel_refused_at is distinct from old.card_cancel_refused_at
          or new.created_by_system is distinct from old.created_by_system
          or (old.created_by_system
              and ((new.status = 'cash_pending' and old.status is distinct from 'cash_pending')
                   or new.refund_method is distinct from old.refund_method
                   or new.transfer_proof is distinct from old.transfer_proof
                   or new.toss_cancel is distinct from old.toss_cancel))) then
    raise exception 'refund_server_column_protected'
      using errcode = 'WC136',
            detail  = format('refund_request_id=%s', old.id);
  end if;
  return new;
end;
$$;

comment on function public.fn_refund_requests_guard_server_columns() is 'refund_requests.card_cancel_refused_at, created_by_system 은 서버만 바꾼다. 시스템 환불 신청의 현금처리중 전이, refund_method, transfer_proof, toss_cancel 도 anon, authenticated 의 직접 UPDATE 는 WC136.';

create or replace trigger trg_refund_requests_guard_server_columns before update of card_cancel_refused_at, created_by_system, status, refund_method, transfer_proof, toss_cancel on public.refund_requests for each row execute function public.fn_refund_requests_guard_server_columns();
