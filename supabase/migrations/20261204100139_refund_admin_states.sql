-- 환불 신청 관리자 상태 모델(REV-02#3, #6), 현금 환급(REV-01-2#7, #8), 환불 처리 대장(REV-04#1, #5, #6).
-- 상태: requested 접수, reviewing 검토중, approved 승인, rejected 반려, cash_pending 현금처리중, completed 환불완료.
-- processing 은 이전 화면이 쓰던 값이라 남긴다(데이터 변경은 마이그레이션에 두지 않는다). 새 흐름은 이 값을 만들지 않는다.
-- 학부모 승인축(approval_status)은 그대로 두고, 관리자는 학부모 승인 전 건을 검토까지만 진행한다.

ALTER TABLE "public"."refund_requests" ADD COLUMN "reject_reason" "text";
ALTER TABLE "public"."refund_requests" ADD COLUMN "transfer_proof" "text";
ALTER TABLE "public"."refund_requests" ADD COLUMN "cash_pending_at" timestamp with time zone;

COMMENT ON COLUMN "public"."refund_requests"."reject_reason" IS '관리자 반려 사유(REV-02#6). 비우면 fn_admin_transition_refund 가 ''사유 미입력''으로 저장한다. 학부모 반려 사유는 approval_reject_reason 이다.';
COMMENT ON COLUMN "public"."refund_requests"."transfer_proof" IS '현금 환급 송금증 번호 또는 송금 내역(REV-01-2#8). 사람이 적은 증빙이고 은행과 자동 대조하지 않는다.';
COMMENT ON COLUMN "public"."refund_requests"."cash_pending_at" IS '현금 환급으로 넘긴 시각(현금처리중 시작). 환불 처리 대장의 처리일은 완료 전까지 이 값이다.';

ALTER TABLE "public"."refund_requests" DROP CONSTRAINT "refund_requests_status_check";
ALTER TABLE "public"."refund_requests" ADD CONSTRAINT "refund_requests_status_check" CHECK (("status" = ANY (ARRAY['requested'::"text", 'reviewing'::"text", 'approved'::"text", 'rejected'::"text", 'cash_pending'::"text", 'completed'::"text", 'processing'::"text"])));

ALTER TABLE "public"."refund_requests" DROP CONSTRAINT "refund_requests_approval_before_processing_check";
ALTER TABLE "public"."refund_requests" ADD CONSTRAINT "refund_requests_approval_before_processing_check" CHECK ((("approval_status" = 'approved'::"text") OR ("status" = ANY (ARRAY['requested'::"text", 'reviewing'::"text", 'rejected'::"text"]))));

ALTER TABLE "public"."refund_requests" DROP CONSTRAINT "refund_requests_refund_method_check";
ALTER TABLE "public"."refund_requests" ADD CONSTRAINT "refund_requests_refund_method_check" CHECK ((("refund_method" IS NULL) OR ("refund_method" = ANY (ARRAY['계좌이체'::"text", '카드취소'::"text", '현금환급'::"text"]))));

ALTER TABLE "public"."refund_requests" ADD CONSTRAINT "refund_requests_reject_reason_status_check" CHECK ((("reject_reason" IS NULL) OR ("status" = 'rejected'::"text")));

ALTER TABLE "public"."refund_requests" ADD CONSTRAINT "refund_requests_cash_proof_check" CHECK ((("refund_method" IS DISTINCT FROM '현금환급'::"text") OR ("status" <> 'completed'::"text") OR ("transfer_proof" IS NOT NULL)));

COMMENT ON CONSTRAINT "refund_requests_status_check" ON "public"."refund_requests" IS '관리자 처리축 6개(REV-02#3) + 이전 processing. 화면 라벨은 src/pages/admin/configs/revenue.ts 와 src/components/mypage/paymentRows.ts 를 함께 고칠 것.';

COMMENT ON CONSTRAINT "refund_requests_approval_before_processing_check" ON "public"."refund_requests" IS '학부모 승인 전(approval_status requested 또는 rejected) 신청은 접수, 검토중, 반려까지만 간다. 승인, 현금처리중, 완료는 approval_status=approved 여야 한다.';

DROP INDEX "public"."refund_requests_open_order_uniq";
CREATE UNIQUE INDEX "refund_requests_open_order_uniq" ON "public"."refund_requests" USING "btree" ("order_id", "order_item_id") NULLS NOT DISTINCT WHERE (("status" = ANY (ARRAY['requested'::"text", 'reviewing'::"text", 'approved'::"text", 'cash_pending'::"text", 'processing'::"text"])) AND ("approval_status" <> 'rejected'::"text") AND ("order_item_ids" IS NULL));

COMMENT ON INDEX "public"."refund_requests_open_order_uniq" IS '주문 전체(order_item_ids IS NULL) 열린 신청(접수, 검토중, 승인, 현금처리중, 이전 처리중)은 주문당 1건. 부분해지 신청 간 겹침은 fn_request_refund(WC061)가 advisory lock 아래에서 검사한다.';

CREATE OR REPLACE FUNCTION "public"."fn_request_refund"("p_order_id" "text", "p_reason" "text", "p_refund_bank" "text" DEFAULT NULL::"text", "p_refund_account" "text" DEFAULT NULL::"text", "p_refund_holder" "text" DEFAULT NULL::"text", "p_order_item_ids" bigint[] DEFAULT NULL::bigint[]) RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order              public.orders;
  v_row                public.refund_requests;
  v_caller             uuid := auth.uid();
  v_status             text;
  v_resp_at            timestamptz;
  v_completed_amount   integer;
  v_quote              record;
  v_overlap            public.refund_requests;
  v_is_virtual_account boolean;
  v_normalized_account text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  select * into v_order from public.orders where id = p_order_id;

  -- 쌍 당사자면 누구나 신청할 수 있다(sql/74 가 좁혔던 것을 되돌린다).
  if v_order.id is null
     or (v_caller is distinct from v_order.student_profile_id
         and v_caller is distinct from v_order.parent_profile_id) then
    raise exception 'order_not_found_or_not_owned' using errcode = 'WC005';
  end if;

  if v_order.status <> 'paid' then
    raise exception 'order_not_refundable' using errcode = 'WC006';
  end if;

  -- 산정 먼저 , 항목 검증(WC060), 전체 승격(§2-10), 금액이 여기서 정해진다.
  -- 이후의 겹침 판정은 산정이 확정한 scope 기준으로 한다(전체 승격된 부분
  -- 선택이 부분 신청으로 남으면 유니크 인덱스 축이 새는 구멍이 된다).
  select * into v_quote
    from public.fn_refund_quote(p_order_id, p_order_item_ids, false, now());

  -- (sql/88, WC057 to Ver10 확장) 학부모가 반려한 신청과 항목이 겹치면 환불
  -- 축 종결이다. 반려는 "이 대상은 환불하지 않는다"는 결정이므로 경로를
  -- 가리지 않는다. NULL(주문 전체)은 모든 항목과 겹친다.
  if exists (
    select 1 from public.refund_requests r
     where r.order_id = p_order_id
       and r.approval_status = 'rejected'
       and (r.order_item_ids is null
            or v_quote.scope = 'order'
            or r.order_item_ids && p_order_item_ids)
  ) then
    raise exception 'refund_request_parent_rejected' using errcode = 'WC057';
  end if;

  -- 열린 신청과의 겹침(WC007 유지 + WC061 신규). 같은 축(주문 전체끼리)은
  -- Ver9 그대로 WC007, 배열이 끼는 겹침은 WC061 , 유니크 인덱스가 못 잡는
  -- 축이라 이 advisory lock 아래 검사가 정본이다(§2-10).
  select r.* into v_overlap
    from public.refund_requests r
   where r.order_id = p_order_id
     and r.status in ('requested', 'reviewing', 'approved', 'cash_pending', 'processing')
     and r.approval_status <> 'rejected'
     and (r.order_item_ids is null
          or v_quote.scope = 'order'
          or r.order_item_ids && p_order_item_ids)
   limit 1;

  if v_overlap.id is not null then
    if v_overlap.order_item_ids is null and v_quote.scope = 'order' then
      raise exception 'duplicate_refund_request' using errcode = 'WC007';
    else
      raise exception 'refund_request_items_overlap'
        using errcode = 'WC061',
              detail  = format('order_id=%s open_request_id=%s , 열린 신청과 대상 항목이 겹친다',
                               p_order_id, v_overlap.id);
    end if;
  end if;

  v_completed_amount := public.fn_refund_completed_amount(p_order_id);
  if v_completed_amount >= v_order.amount then
    raise exception 'refund_amount_exceeds_paid'
      using errcode = 'WC037',
            detail  = format('order_id=%s completed_amount=%s orders.amount=%s',
                              p_order_id, v_completed_amount, v_order.amount);
  end if;

  -- 승인축 , 학생 신청은 학부모 확인 대기, 학부모(결제자) 신청은 즉시 승인
  -- (refund_requests_parent_auto_approve_check 가 요구하는 값이다).
  if v_caller = v_order.parent_profile_id then
    v_status  := 'approved';
    v_resp_at := now();
  else
    v_status  := 'requested';
    v_resp_at := null;
  end if;

  -- 계좌번호는 숫자만 남긴 뒤 판정, 저장 양쪽에 쓴다(20260822000002 원문).
  v_normalized_account := regexp_replace(p_refund_account, '[^0-9]', '', 'g');

  -- WC058 , 학부모 본인 신청(즉시 approved)이 가상계좌 결제 건이면 환불계좌
  -- 3필드 필수(20260822000002 원문).
  if v_status = 'approved' then
    v_is_virtual_account := (v_order.raw -> 'virtualAccount') is not null
      and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

    if v_is_virtual_account
       and (coalesce(btrim(p_refund_bank), '') = ''
            or coalesce(v_normalized_account, '') = ''
            or coalesce(btrim(p_refund_holder), '') = '') then
      raise exception 'refund_account_required_for_virtual_account'
        using errcode = 'WC058';
    end if;
  end if;

  insert into public.refund_requests (
    user_id, order_id, order_item_id, order_name, amount, reason,
    refund_bank, refund_account, refund_holder, status,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at,
    gross_amount, policy_code, needs_review, quote,
    order_item_ids, within_withdrawal, bundle_return_amount, terms_version
  ) values (
    v_caller, v_order.id, null, v_order.order_name, v_quote.refund_amount, p_reason,
    p_refund_bank, nullif(v_normalized_account, ''), p_refund_holder, 'requested',
    v_order.student_profile_id, v_order.parent_profile_id, v_caller,
    v_status, v_resp_at,
    v_quote.gross_amount, v_quote.policy_code, v_quote.needs_review, v_quote.lines,
    case when v_quote.scope = 'order' then null else p_order_item_ids end,
    v_quote.within_withdrawal, v_quote.bundle_return_amount, 'v10'
  )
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

  -- 재견적 가드(WC039) , 신청 이후 추가 이용이 생겨 산정액이 줄었으면
  -- 거부한다. 금액이 바뀌면 신청자에게 다시 동의를 받아야 하므로 조용히
  -- 깎지 않는다. 신청 시점과 같은 조건(대상 항목, 회사 귀책)으로 재현한다.
  --
  -- terms_version='v9' 행은 이 비교를 건너뛴다(§3-4) , Ver9 산식(100원
  -- 내림)으로 확정, 동의된 금액을 v10 산식과 비교하면 만료 규칙(expired
  -- 0원) 등으로 정당한 완료까지 막힌다. WC037 누적 상한은 그대로 지킨다.
  if v_row.terms_version <> 'v9' then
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
  v_revoke_result := public.fn_revoke_program_access_for_order(
    v_row.order_id, v_order.user_id, 'refunded', 'refund_completed',
    v_row.order_item_ids);

  -- 주문 종결은 살아있는 부여가 0이 됐을 때만(§3-2). 부분환불 주문은
  -- 'paid' 로 남고, "일부 환불" 표시는 화면이 완료 누적액으로 파생한다
  -- (§2-11 , orders_status_check 에 새 상태를 만들지 않는다).
  if not exists (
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
  if v_row.terms_version <> 'v9' then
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

CREATE OR REPLACE FUNCTION "public"."fn_admin_transition_refund"("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text" DEFAULT NULL::"text") RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_row    public.refund_requests;
  v_from   text;
  v_to     text;
  v_reason text;
begin
  if not public.is_admin() then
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

  -- 지금 상태가 출발 상태일 때만 바꾼다. 행 잠금 아래 판정이라 두 관리자가 동시에 눌러도 한 번만 바뀐다.
  if v_row.status <> v_from then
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

ALTER FUNCTION "public"."fn_admin_transition_refund"("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text") OWNER TO "postgres";

COMMENT ON FUNCTION "public"."fn_admin_transition_refund"("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text") IS '관리자 환불 신청 상태 전이(REV-02#3, #5, #6). start_review 접수 to 검토중, approve 검토중 to 승인(학부모 승인 필요, WC035), reject 검토중 to 반려(빈 사유는 사유 미입력). 그 밖의 출발 상태는 WC036. 환불완료는 이 함수로 가지 않는다(fn_complete_refund 전용).';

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

  -- 돈이 사람 손으로 나가기 전에 fn_complete_refund 와 같은 재견적(WC039)과 누적 상한(WC037)을 본다.
  if v_row.terms_version <> 'v9' then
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

ALTER FUNCTION "public"."fn_start_cash_refund"("p_refund_request_id" bigint) OWNER TO "postgres";

COMMENT ON FUNCTION "public"."fn_start_cash_refund"("p_refund_request_id" bigint) IS '현금 환급 등록(REV-01-2#7). 승인(또는 이전 처리중) 건만 현금처리중으로 넘기고 환불 방법 현금환급, 시각, 처리자를 남긴다. 재견적 WC039, 누적 상한 WC037(완료와 현금처리중 합)을 먼저 본다. 이용권 회수와 주문 종결은 완료(fn_complete_cash_refund) 때 한다.';

CREATE OR REPLACE FUNCTION "public"."fn_complete_cash_refund"("p_refund_request_id" bigint, "p_transfer_proof" "text") RETURNS "public"."refund_requests"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order_id text;
  v_row      public.refund_requests;
  v_proof    text := nullif(btrim(p_transfer_proof), '');
begin
  if not public.is_admin() then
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

ALTER FUNCTION "public"."fn_complete_cash_refund"("p_refund_request_id" bigint, "p_transfer_proof" "text") OWNER TO "postgres";

COMMENT ON FUNCTION "public"."fn_complete_cash_refund"("p_refund_request_id" bigint, "p_transfer_proof" "text") IS '현금 환급 완료 처리(REV-01-2#8). 송금 증빙이 비면 WC130, 현금처리중이 아니면 WC036. 증빙을 적고 fn_complete_refund 로 완료한다.';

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
    "handler"."name" AS "processed_by_name",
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

COMMENT ON VIEW "public"."admin_refund_ledger" IS '「환불 처리 대장」 화면의 원천(REV-04). 완료 건과 진행 중인 현금처리중 건을 함께 싣는다. 처리일(processed_at)은 완료 시각, 완료 전에는 현금 환급으로 넘긴 시각이다. 결제사 거래번호는 토스 취소 응답의 transactionKey, 송금 증빙은 transfer_proof. reason_label 은 사유에 접수 경로 꼬리표를 붙인 값이다(REV-04#3, 지금은 온라인 신청만 대장에 오른다). security_invoker=on 이라 refund_requests 의 RLS 가 그대로 적용된다.';

REVOKE ALL ON FUNCTION "public"."fn_admin_transition_refund"("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."fn_admin_transition_refund"("p_refund_request_id" bigint, "p_action" "text", "p_reason" "text") TO "authenticated";
REVOKE ALL ON FUNCTION "public"."fn_start_cash_refund"("p_refund_request_id" bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."fn_start_cash_refund"("p_refund_request_id" bigint) TO "authenticated";
REVOKE ALL ON FUNCTION "public"."fn_complete_cash_refund"("p_refund_request_id" bigint, "p_transfer_proof" "text") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "public"."fn_complete_cash_refund"("p_refund_request_id" bigint, "p_transfer_proof" "text") TO "authenticated";
