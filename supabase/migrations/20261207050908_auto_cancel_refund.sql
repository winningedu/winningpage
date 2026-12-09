-- 반려, 대체로 닫힌 주문에 늦게 온 결제의 환불(사용자 결정 2026-12-07, 결정 3과 4).
-- 카드, 간편결제 자동 취소가 실패하거나 닫힌 주문에 가상계좌 입금이 오면 토스 웹훅이 fn_open_auto_cancel_refund 로 실패 기록과
-- 학부모 명의 승인 환불 신청(주문 전액)을 한 트랜잭션에서 만든다. 관리자가 환불처리(complete-refund)로 마친다.
-- 자동 취소가 성공하면 fn_record_auto_cancel 이 주문 기록과 환불 처리 대장의 처리완료 행(카드취소, 처리자 시스템)을 함께 남긴다.
-- 결정 4: 늦게 승인된 결제와 그 취소를 한 쌍으로 센다. 매출 항목(admin_revenue_items)은 결제일에, 환불 처리 대장은 처리일에 잡혀 합이 0이다.

alter table public.refund_requests
  add column created_by_system boolean not null default false;

alter table public.refund_requests
  add column card_cancel_refused_at timestamptz;

comment on column public.refund_requests.created_by_system is '토스 웹훅이 닫힌 주문의 늦은 결제를 돌려주려고 학부모 이름으로 만든 환불 신청(fn_open_auto_cancel_refund, fn_record_auto_cancel). 재견적과 쿠폰 복원을 하지 않는다.';
comment on column public.refund_requests.card_cancel_refused_at is '토스가 이 환불의 결제를 더는 취소할 수 없다고 답한 시각(EXCEED_MAX_REFUND_DUE, 취소되지 않은 NOT_CANCELABLE_PAYMENT). 시스템 환불의 카드 결제는 이 값이 있어야 현금 환급한다(WC132).';

-- 서버만 쓰는 두 컬럼은 관리자 토큰의 직접 UPDATE(RLS refund_requests_admin_update_all, 어드민 섹션 편집기)로 바꾸지 못하게 한다(WC136).
-- 표 권한(GRANT ALL TO authenticated)이 있으면 컬럼 단위 REVOKE 는 효과가 없어(PostgreSQL REVOKE 문서) 트리거로 막는다.
-- 판정은 current_user 다. PostgREST 는 JWT 역할로 SET ROLE 해 관리자 토큰은 authenticated, 서버 키(complete-refund 의 취소 불가 기록)는 service_role 이고,
-- SECURITY DEFINER 함수 안에서는 소유자(postgres)다. auth.role() 은 JWT 값이라 definer 함수 안에서도 authenticated 로 남아 서버 함수와 직접 UPDATE 를 가르지 못한다.
-- 그래서 이 함수는 SECURITY INVOKER 다(definer 면 current_user 가 늘 소유자가 된다).
create or replace function public.fn_refund_requests_guard_server_columns() returns trigger
  language plpgsql
  set search_path to ''
  as $$
begin
  if (new.card_cancel_refused_at is distinct from old.card_cancel_refused_at
      or new.created_by_system is distinct from old.created_by_system)
     and current_user in ('anon', 'authenticated') then
    raise exception 'refund_server_column_protected'
      using errcode = 'WC136',
            detail  = format('refund_request_id=%s', old.id);
  end if;
  return new;
end;
$$;

comment on function public.fn_refund_requests_guard_server_columns() is 'refund_requests.card_cancel_refused_at, created_by_system 은 서버(service_role, SECURITY DEFINER 함수)만 바꾼다. anon, authenticated 의 직접 UPDATE 는 WC136.';

revoke all on function public.fn_refund_requests_guard_server_columns() from public, anon, authenticated;

create or replace trigger trg_refund_requests_guard_server_columns before update of card_cancel_refused_at, created_by_system on public.refund_requests for each row execute function public.fn_refund_requests_guard_server_columns();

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

  -- 학부모 이름으로 만든다: requested_by = user_id = parent_profile_id 라 refund_requests_parent_auto_approve_check,
  -- refund_requests_user_id_is_requester_check, refund_requests_requested_by_pair_check 를 지킨다.
  insert into public.refund_requests (
    user_id, order_id, order_name, amount, reason, status,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, gross_amount, terms_version,
    created_by_system
  ) values (
    v_order.parent_profile_id, v_order.id, v_order.order_name, v_order.amount,
    case p_kind
      when 'card_cancel_failed' then '[자동 취소 실패] 반려하거나 대체한 신청에 늦게 승인된 결제를 환불합니다.'
      else '[입금 후 환불] 반려하거나 대체한 신청에 들어온 가상계좌 입금을 환불합니다.'
    end,
    'approved',
    v_order.student_profile_id, v_order.parent_profile_id, v_order.parent_profile_id,
    'approved', now(), v_order.amount, 'v10',
    true
  )
  returning * into v_row;

  return v_row;
end;
$$;

alter function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) owner to postgres;

comment on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) is '반려, 대체로 닫힌 주문에 늦게 온 결제를 돌려줄 시스템 환불 신청(학부모 명의, 승인, 주문 전액)을 실패 또는 입금 기록과 한 트랜잭션에서 만든다. card_cancel_failed 는 토스 자동 취소 실패, virtual_account_deposit 은 가상계좌 입금(계좌 없음). 주문당 하나를 다시 쓴다. 자동 취소가 이미 기록된 주문은 새로 열지 않고 그 처리완료 행을 돌려준다. 닫히지 않은 주문은 WC133.';

revoke all on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fn_open_auto_cancel_refund(text, text, timestamptz, text, text, jsonb) to service_role;

create or replace function public.fn_record_auto_cancel(p_order_id text, p_paid_at timestamptz, p_method text, p_cancel jsonb, p_auto_cancel jsonb)
returns public.refund_requests
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_order   public.orders;
  v_row     public.refund_requests;
  v_open    public.refund_requests;
  v_settled integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  if v_order.approval_status not in ('rejected', 'superseded') then
    raise exception 'order_not_closed' using errcode = 'WC133';
  end if;

  -- 앞선 전송이 이미 기록했다. 같은 행을 돌려준다.
  if jsonb_typeof(v_order.raw) = 'object' and v_order.raw ? 'auto_cancel' then
    select r.* into v_row
      from public.refund_requests r
     where r.order_id = p_order_id and r.created_by_system and r.status = 'completed'
     order by r.id
     limit 1;
    return v_row;
  end if;

  -- 앞선 자동 취소 실패로 연 시스템 신청(관리자 처리 전)이 있으면 그 신청을 이 토스 취소로 닫는다. 새 행을 넣으면 같은 결제를 두 번 돌려준다.
  select r.* into v_open
    from public.refund_requests r
   where r.order_id = p_order_id
     and r.created_by_system
     and r.status in ('approved', 'processing')
   order by r.id
   limit 1
   for update;

  -- 이미 돌려준(완료) 금액이나 사람이 송금 중인(현금처리중) 금액이 있으면 전액 취소를 더 기록하지 않는다(fn_complete_refund 의 누적 상한과 같다).
  select coalesce(sum(r.amount), 0) into v_settled
    from public.refund_requests r
   where r.order_id = p_order_id
     and r.status in ('completed', 'cash_pending');
  if v_settled + v_order.amount > v_order.amount then
    raise exception 'refund_amount_exceeds_paid'
      using errcode = 'WC037',
            detail  = format('order_id=%s settled_amount=%s orders.amount=%s', p_order_id, v_settled, v_order.amount);
  end if;

  update public.orders
     set status  = 'canceled',
         paid_at = coalesce(paid_at, p_paid_at),
         method  = coalesce(method, p_method),
         raw     = case when jsonb_typeof(raw) = 'object' then raw else '{}'::jsonb end
                   || jsonb_build_object('auto_cancel', p_auto_cancel)
   where id = p_order_id;

  if v_open.id is not null then
    -- refund_requests_guard_direct_completion 은 이 설정이 있는 완료만 받는다(fn_complete_refund 와 같은 방식).
    perform set_config('winning.refund_completing', v_open.id::text, true);
    update public.refund_requests
       set status        = 'completed',
           refund_method = '카드취소',
           toss_cancel   = p_cancel,
           completed_at  = now()
     where id = v_open.id
    returning * into v_row;
    return v_row;
  end if;

  -- 환불 처리 대장(REV-04)의 처리완료 행. 처리자(processed_by)는 비워 대장이 시스템으로 보인다. 결제사 거래번호는 toss_cancel 의 transactionKey.
  -- 완료로 바로 넣는다. refund_requests_guard_direct_completion 은 UPDATE 트리거라 INSERT 에는 걸리지 않는다.
  insert into public.refund_requests (
    user_id, order_id, order_name, amount, reason, status, refund_method, toss_cancel, completed_at,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, gross_amount, terms_version,
    created_by_system
  ) values (
    v_order.parent_profile_id, v_order.id, v_order.order_name, v_order.amount,
    '[자동 취소] 반려하거나 대체한 신청에 늦게 승인된 결제를 취소했습니다.',
    'completed', '카드취소', p_cancel, now(),
    v_order.student_profile_id, v_order.parent_profile_id, v_order.parent_profile_id,
    'approved', now(), v_order.amount, 'v10',
    true
  )
  returning * into v_row;

  return v_row;
end;
$$;

alter function public.fn_record_auto_cancel(text, timestamptz, text, jsonb, jsonb) owner to postgres;

comment on function public.fn_record_auto_cancel(text, timestamptz, text, jsonb, jsonb) is '반려, 대체로 닫힌 주문의 늦은 승인을 토스가 취소한 뒤 부른다. 주문을 canceled 로 두고 raw.auto_cancel 과 결제일을 남기며, 환불 처리 대장에 처리완료 카드취소 행(처리자 시스템)을 같은 트랜잭션으로 넣는다. 관리자 처리 전인 시스템 신청이 있으면 새 행 대신 그 신청을 이 취소로 완료한다. 완료나 현금처리중 환불이 이미 있으면 WC037. 재전송은 같은 행을 돌려준다.';

revoke all on function public.fn_record_auto_cancel(text, timestamptz, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fn_record_auto_cancel(text, timestamptz, text, jsonb, jsonb) to service_role;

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

CREATE OR REPLACE FUNCTION "public"."fn_start_cash_refund"("p_refund_request_id" bigint) RETURNS "public"."refund_requests"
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
  if not public.is_admin() then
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

CREATE OR REPLACE FUNCTION "public"."fn_admin_requote_refund"("p_refund_request_id" bigint, "p_company_fault" boolean) RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order_id text;
  v_row      public.refund_requests;
  v_quote    record;
begin
  if not public.is_admin() then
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

CREATE OR REPLACE VIEW "public"."admin_refund_ledger" WITH ("security_invoker"='on') AS
 SELECT "r"."id",
    "r"."completed_at",
    "r"."order_id",
    COALESCE("student"."name", "payer"."name") AS "student_name",
    COALESCE("student"."org_code", "payer"."org_code") AS "org_code",
    "r"."order_name" AS "program_name",
    "o"."amount" AS "paid_amount",
    "r"."amount" AS "refund_amount",
    "r"."refund_method",
        CASE
            WHEN ("r"."created_by_system" AND ("r"."processed_by" IS NULL)) THEN '시스템'::"text"
            ELSE "handler"."name"
        END AS "processed_by_name",
    "r"."reason",
    "r"."admin_memo",
    "r"."status",
    "tenant"."name" AS "tenant_name",
    COALESCE("r"."completed_at", "r"."cash_pending_at") AS "processed_at",
    ("r"."toss_cancel" ->> 'transactionKey'::"text") AS "transaction_key",
    "r"."transfer_proof",
    concat_ws(' ', "r"."reason", ('(온라인 신청 #' || "r"."id" || ' 연계)')) AS "reason_label"
   FROM ((((("public"."refund_requests" "r"
     LEFT JOIN "public"."orders" "o" ON (("o"."id" = "r"."order_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "r"."student_profile_id")))
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "r"."user_id")))
     LEFT JOIN "public"."profiles" "handler" ON (("handler"."id" = "r"."processed_by")))
     LEFT JOIN "public"."tenants" "tenant" ON (("tenant"."id" = COALESCE("student"."tenant_id", "payer"."tenant_id"))))
  WHERE ("r"."status" = ANY (ARRAY['completed'::"text", 'cash_pending'::"text"]));

CREATE OR REPLACE VIEW "public"."admin_revenue_items" WITH ("security_invoker"='on') AS
 WITH "item_base" AS (
         SELECT "oi"."id" AS "order_item_id",
            "oi"."order_id",
            "oi"."service_key",
            "oi"."name" AS "item_name",
            COALESCE("oi"."quantity", 1) AS "quantity",
            (COALESCE("oi"."list_price", "oi"."price", 0) * COALESCE("oi"."quantity", 1)) AS "list_amount",
            "o"."user_id" AS "payer_profile_id",
            "o"."student_profile_id",
            "o"."discount_amount" AS "order_discount_amount",
            "o"."paid_at",
            "o"."status" AS "order_status",
            "o"."method",
            "o"."raw",
            "sum"((COALESCE("oi"."list_price", "oi"."price", 0) * COALESCE("oi"."quantity", 1))) OVER (PARTITION BY "oi"."order_id") AS "order_list_total"
           FROM ("public"."order_items" "oi"
             JOIN "public"."orders" "o" ON (("o"."id" = "oi"."order_id")))
        ), "item_amounts" AS (
         SELECT "b"."order_item_id",
            "b"."order_id",
            "b"."service_key",
            "b"."item_name",
            "b"."quantity",
            "b"."list_amount",
            "b"."payer_profile_id",
            "b"."student_profile_id",
            "b"."order_discount_amount",
            "b"."paid_at",
            "b"."order_status",
            "b"."method",
            "b"."raw",
            "b"."order_list_total",
                CASE
                    WHEN ("b"."order_list_total" > 0) THEN "round"(((("b"."order_discount_amount")::numeric * ("b"."list_amount")::numeric) / ("b"."order_list_total")::numeric))
                    ELSE (0)::numeric
                END AS "discount_amount"
           FROM "item_base" "b"
        )
 SELECT "a"."order_item_id",
    "a"."order_id",
    "a"."paid_at",
    "a"."order_status",
    "a"."method",
    "a"."payer_profile_id",
    "payer"."name" AS "payer_name",
    "payer"."email" AS "payer_email",
    "a"."student_profile_id",
    "student"."name" AS "student_name",
    "a"."service_key",
    "a"."item_name",
    "a"."quantity",
    "a"."list_amount",
    "a"."discount_amount",
    (("a"."list_amount")::numeric - "a"."discount_amount") AS "paid_amount",
    COALESCE("refund"."refunded_amount", (0)::bigint) AS "refunded_amount",
        CASE
            WHEN (COALESCE("refund"."refunded_amount", (0)::bigint) > 0) THEN 'refunded'::"text"
            ELSE 'normal'::"text"
        END AS "revenue_status",
    ((("a"."list_amount")::numeric - "a"."discount_amount") - (COALESCE("refund"."refunded_amount", (0)::bigint))::numeric) AS "net_amount",
    ("a"."raw" -> 'card' ->> 'issuerCode') AS "card_issuer_code",
    ("a"."raw" -> 'card' ->> 'approveNo') AS "approve_no",
    ("a"."raw" -> 'easyPay' ->> 'provider') AS "easy_pay_provider"
   FROM ((("item_amounts" "a"
     LEFT JOIN "public"."profiles" "payer" ON (("payer"."id" = "a"."payer_profile_id")))
     LEFT JOIN "public"."profiles" "student" ON (("student"."id" = "a"."student_profile_id")))
     LEFT JOIN LATERAL ( SELECT "sum"("r"."amount") AS "refunded_amount"
           FROM "public"."refund_requests" "r"
          WHERE (("r"."order_item_id" = "a"."order_item_id") AND ("r"."status" = 'completed'::"text"))) "refund" ON (true))
  WHERE (("a"."order_status" = ANY (ARRAY['paid'::"text", 'refunded'::"text"])) OR (EXISTS ( SELECT 1
           FROM "public"."refund_requests" "sr"
          WHERE (("sr"."order_id" = "a"."order_id") AND "sr"."created_by_system"))));
