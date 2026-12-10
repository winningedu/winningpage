-- 학생 본인 결제: 만 14세 이상 학생은 학부모 연결과 동의 없이 본인 명의로 결제한다.
-- 근거 decisions.md parent-student-payment (1)-2(주문 모양), (2)-1(만 14세), (2)-5(환불 즉시 승인), (2)-6(동의만 함 폐지). 2026-12-10.
--
-- 본인 주문은 approval_method='self', parent_profile_id 없음, user_id = student_profile_id 다.
-- 확장만 한다: 기존 주문과 이전 앱이 쓰는 값은 지우지 않는다.

alter table public.orders alter column parent_profile_id drop not null;
alter table public.refund_requests alter column parent_profile_id drop not null;

alter table public.orders drop constraint orders_approval_method_check;
alter table public.orders
  add constraint orders_approval_method_check
  check (approval_method in ('consent_only', 'parent_pays', 'self'));

alter table public.orders
  add constraint orders_self_pairing_check
  check ((approval_method = 'self') = (parent_profile_id is null));

-- CHECK 는 NULL 을 통과시키므로 학부모가 없는 본인 주문의 결제자를 따로 적는다.
alter table public.orders drop constraint orders_user_id_is_payer_check;
alter table public.orders
  add constraint orders_user_id_is_payer_check
  check (
    (approval_method = 'self' and user_id = student_profile_id)
    or (approval_method <> 'self' and user_id = parent_profile_id)
    or (approval_method = 'consent_only' and user_id = student_profile_id)
  );

comment on constraint orders_user_id_is_payer_check on public.orders is 'orders.user_id 는 결제자다. 학부모 결제 주문은 parent_profile_id 와 같고, 학생 본인 주문과 동의만 함 주문은 student_profile_id 와 같다.';
comment on column public.orders.approval_method is '승인 방식. parent_pays = 학부모가 수락하고 직접 결제(기본값), consent_only = 학부모 동의 뒤 학생 결제(2026-12-10 폐지, 기존 주문만), self = 만 14세 이상 학생 본인 결제.';
comment on column public.orders.parent_profile_id is '결제 요청에 응답하는 학부모. 학생 본인 주문(self)은 NULL 이다.';

CREATE OR REPLACE FUNCTION "public"."fn_request_enrollment"("p_order_id" "text", "p_student_profile_id" "uuid", "p_parent_profile_id" "uuid", "p_customer_email" "text", "p_order_name" "text", "p_items" "jsonb", "p_list_amount" integer, "p_subtotal" integer) RETURNS TABLE("order_id" "text", "amount" integer, "discount_amount" integer)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_discount_amount integer;
  v_amount          integer;
  v_prod            record;
  v_addon           record;
begin
  if p_order_id is null or p_subtotal is null or p_list_amount is null then
    raise exception 'order_id/list_amount/subtotal required';
  end if;

  -- p_parent_profile_id 가 null 이면 학생 본인 결제다(decisions (1)-2, (2)-1).
  if p_student_profile_id is null then
    raise exception 'enrollment_pair_required' using errcode = 'WC019';
  end if;
  if p_student_profile_id = p_parent_profile_id then
    raise exception 'enrollment_pair_same_profile' using errcode = 'WC020';
  end if;

  -- 학생 축 advisory lock 유지(sql/71), 동시에 들어온 같은 학생의 요청을
  -- 직렬화한다. 학부모 축이 아니라 학생 축인 이유는 한 학부모가 여러 자녀를
  -- 동시에 신청시키는 정상 흐름까지 직렬화하지 않기 위해서다.
  perform pg_advisory_xact_lock(hashtextextended(p_student_profile_id::text, 101));

  -- 학생 본인 결제는 학부모 연결과 동의 없이 만 14세 이상만 한다.
  if p_parent_profile_id is null then
    if not public.fn_student_can_pay_alone(p_student_profile_id) then
      raise exception 'student_cannot_pay_alone' using errcode = 'WC044';
    end if;
  elsif not public.fn_is_linked_pair(p_student_profile_id, p_parent_profile_id) then
    raise exception 'pair_not_linked' using errcode = 'WC042';
  end if;

  -- ⚠ 여기 있던 WC043(중복 열린 요청 차단) EXISTS 블록을 제거했다.
  --   파일 상단 "왜 되돌리나" 참고.

  -- 추가 이용권(addon_only) 및 수량 검증. 추가 이용권은 같은 program_key 의
  -- 살아있는 부여가 있는 학생만 주문할 수 있고 수량 1~10, 그 외 상품은 수량 1 만 허용한다.
  for v_addon in
    select p.addon_only, p.program_key,
           coalesce((it ->> 'quantity')::integer, 1) as quantity
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as it
      join public.products p on p.id = (it ->> 'product_id')::uuid
  loop
    if v_addon.addon_only and not exists (
      select 1 from public.program_access_grants g
       where g.profile_id  = p_student_profile_id
         and g.program_key = v_addon.program_key
         and g.revoked_at is null
         and (g.expires_at is null or g.expires_at > now())
    ) then
      raise exception 'addon_requires_live_grant' using errcode = 'WC067';
    end if;

    if (v_addon.addon_only and (v_addon.quantity < 1 or v_addon.quantity > 10))
       or (not v_addon.addon_only and v_addon.quantity <> 1) then
      raise exception 'invalid_quantity' using errcode = 'WC068';
    end if;
  end loop;

  -- 신규(2026-09-01), org 한정 상품 서버 검증. p_items 는 클라이언트가
  -- 넘긴다(이 함수는 auth.uid() 를 참조하지 않는다, 신뢰 경계는 호출부
  -- api/request-enrollment.js) 그래도 tenant_id/sale_ends_at/구매 이력은
  -- 여기서 products 를 직접 조회해 재검증한다.
  for v_prod in
    select p.id as product_id, p.tenant_id, p.sale_ends_at
      from public.products p
     where p.id in (
       select (it ->> 'product_id')::uuid
         from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as it
     )
       and (p.tenant_id is not null or p.sale_ends_at is not null)
  loop
    if v_prod.tenant_id is not null
       and not public.fn_tenant_matches(
             v_prod.tenant_id, p_student_profile_id, p_parent_profile_id) then
      raise exception 'product_org_mismatch' using errcode = 'WC064';
    end if;

    if v_prod.sale_ends_at is not null and now() >= v_prod.sale_ends_at then
      raise exception 'product_sale_ended' using errcode = 'WC065';
    end if;

    if v_prod.tenant_id is not null and exists (
      select 1
        from public.orders o
        join public.order_items oi on oi.order_id = o.id
       where o.student_profile_id = p_student_profile_id
         and o.status in ('paid', 'waiting_deposit')
         and oi.product_id = v_prod.product_id
    ) then
      raise exception 'product_purchase_limit' using errcode = 'WC066';
    end if;
  end loop;

  v_discount_amount := p_list_amount - p_subtotal;
  v_amount          := p_subtotal;

  if v_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'WC001';
  end if;

  insert into public.orders
    (id, user_id, student_profile_id, parent_profile_id, status, order_name,
     list_amount, discount_amount, amount, customer_email,
     approval_method, approval_status, responded_at)
  values
    (p_order_id, coalesce(p_parent_profile_id, p_student_profile_id), p_student_profile_id, p_parent_profile_id,
     'pending', p_order_name, p_list_amount, v_discount_amount, v_amount, p_customer_email,
     case when p_parent_profile_id is null then 'self' else 'parent_pays' end,
     case when p_parent_profile_id is null then 'approved' else 'requested' end,
     case when p_parent_profile_id is null then now() end);

  insert into public.order_items
    (order_id, product_id, product_slug, service_key, name, list_price, price, quantity)
  select
    p_order_id,
    (it->>'product_id')::uuid,
    it->>'product_slug',
    it->>'service_key',
    it->>'name',
    coalesce((it->>'list_price')::integer, 0),
    coalesce((it->>'price')::integer, 0),
    coalesce((it->>'quantity')::integer, 1)
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as it;

  return query
    select p_order_id, v_amount, v_discount_amount;
end;
$$;

create or replace function public.fn_claim_order_payment(p_order_id text, p_payer uuid) returns jsonb
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order public.orders;
  v_now   timestamptz := now();
begin
  select * into v_order from public.orders where id = p_order_id for update;
  -- 읽은 뒤에 주문이 사라질 수 없으므로 없는 주문도 처리된 주문으로 본다.
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'already_processed');
  end if;

  if v_order.approval_status <> 'approved' then
    return jsonb_build_object(
      'ok', false, 'reason', 'not_approved',
      'order_status', v_order.status, 'approval_status', v_order.approval_status
    );
  end if;

  if v_order.status = 'refunded' then
    return jsonb_build_object('ok', false, 'reason', 'refunded', 'order_status', v_order.status);
  end if;

  -- failed 는 종결이 아니다(토스 일시 장애 뒤 재시도). 그 밖의 상태는 이미 처리된 주문이다.
  if v_order.status not in ('pending', 'failed') then
    return jsonb_build_object('ok', false, 'reason', 'already_processed', 'order_status', v_order.status);
  end if;

  -- 결제자는 orders.user_id 이고, 동의만 함 주문과 학생 본인 주문은 학생만, 그 밖의 주문은 학생이 아닌 사람만 결제한다.
  if v_order.user_id is distinct from p_payer
     or (v_order.approval_method in ('consent_only', 'self')) <> (p_payer = v_order.student_profile_id) then
    return jsonb_build_object('ok', false, 'reason', 'payer_mismatch');
  end if;

  if v_order.approval_method = 'consent_only'
     and not coalesce(public.fn_is_linked_pair(v_order.student_profile_id, v_order.parent_profile_id), false) then
    return jsonb_build_object('ok', false, 'reason', 'parent_link_removed');
  end if;

  update public.orders
     set payment_started_at = v_now
   where id = p_order_id;

  return jsonb_build_object('ok', true, 'started_at', v_now);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."fn_request_refund"("p_order_id" "text", "p_reason" "text", "p_refund_bank" "text" DEFAULT NULL::"text", "p_refund_account" "text" DEFAULT NULL::"text", "p_refund_holder" "text" DEFAULT NULL::"text", "p_order_item_ids" bigint[] DEFAULT NULL::bigint[], "p_account_parent_named" boolean DEFAULT false) RETURNS "public"."refund_requests"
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
  -- 학생 본인 주문은 결제자인 학생의 신청이 즉시 승인이다(decisions (2)-5).
  if v_caller = v_order.parent_profile_id
     or (v_order.approval_method = 'self' and v_caller = v_order.user_id) then
    v_status  := 'approved';
    v_resp_at := now();
  else
    v_status  := 'requested';
    v_resp_at := null;
  end if;

  -- 계좌번호는 숫자만 남긴 뒤 판정, 저장 양쪽에 쓴다(20260822000002 원문).
  v_normalized_account := regexp_replace(p_refund_account, '[^0-9]', '', 'g');

  -- 학생 명의 계좌가 없다는 선택(p_account_parent_named)은 학생이 결제한 가상계좌 주문에만 있다(사용자 결정 2026-12-07).
  -- 토스는 환불계좌 예금주가 결제한 구매자명과 같아야 환불하므로, 학생 명의 계좌가 없으면 학부모 명의 계좌를 받아 어드민이 현금 환급으로 처리한다.
  if p_account_parent_named
     and not ((v_order.raw -> 'virtualAccount') is not null
              and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb
              and v_order.user_id = v_order.student_profile_id) then
    raise exception 'account_parent_named_not_allowed' using errcode = 'WC131';
  end if;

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
    order_item_ids, within_withdrawal, bundle_return_amount, terms_version,
    account_parent_named
  ) values (
    v_caller, v_order.id, null, v_order.order_name, v_quote.refund_amount, p_reason,
    p_refund_bank, nullif(v_normalized_account, ''), p_refund_holder, 'requested',
    v_order.student_profile_id, v_order.parent_profile_id, v_caller,
    v_status, v_resp_at,
    v_quote.gross_amount, v_quote.policy_code, v_quote.needs_review, v_quote.lines,
    case when v_quote.scope = 'order' then null else p_order_item_ids end,
    v_quote.within_withdrawal, v_quote.bundle_return_amount, 'v10',
    coalesce(p_account_parent_named, false)
  )
  returning * into v_row;

  return v_row;
end;
$$;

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
  v_parent_named       boolean;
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

  select * into v_order from public.orders where id = v_row.order_id;

  -- 결제한 사람(학부모 결제 주문은 학부모, 학생 결제 주문은 학생)과 그 주문의 학부모가 넣을 수 있다.
  if auth.uid() is distinct from v_row.user_id
     and v_row.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_refund_parent' using errcode = 'WC027';
  end if;

  -- 관리자가 처리하기 전(승인)인 시스템 신청만 계좌를 받는다. 토스 취소가 기록된(toss_cancel) 신청은 돈이 이미 움직였을 수 있어 바꾸지 않는다.
  if not v_row.created_by_system
     or v_row.status <> 'approved'
     or v_row.toss_cancel is not null then
    raise exception 'refund_account_not_settable' using errcode = 'WC134';
  end if;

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

  -- 학생 결제 주문은 학생이 넣은 계좌가 학생 명의다. 학부모가 넣은 계좌는 학부모 명의로 표시해 현금 환급으로만 처리한다(REV-02#1, REV-04).
  v_parent_named := coalesce(p_account_parent_named, false)
    or (v_order.user_id = v_order.student_profile_id
        and coalesce(v_row.parent_profile_id = auth.uid(), false));

  update public.refund_requests
     set refund_bank          = btrim(p_refund_bank),
         refund_account       = v_normalized_account,
         refund_holder        = btrim(p_refund_holder),
         account_parent_named = v_parent_named
   where id = p_refund_request_id
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.fn_manual_refund_context(p_order_id text) returns jsonb
  language plpgsql stable security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order        public.orders;
  v_payer_name   text;
  v_student_name text;
  v_tz           text;
  v_student_paid boolean;
  v_virtual      boolean;
  v_hint         jsonb;
  v_items        jsonb;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  select nullif(btrim(p.time_zone), '') into v_tz
    from public.profiles p
   where p.id = v_order.user_id;

  select p.name into v_student_name
    from public.profiles p
   where p.id = v_order.student_profile_id;

  v_student_paid := v_order.approval_method in ('consent_only', 'self');
  v_virtual := (v_order.raw -> 'virtualAccount') is not null
    and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

  -- 결제자(REV-01#13)는 승인된 결제나 발급된 가상계좌가 있는 주문에서만 orders.user_id 다. 동의 전에는 user_id 가 아직 학부모라 결제할 사람이 정해지지 않은 주문은 비워 둔다.
  if v_order.paid_at is not null or v_virtual then
    select p.name into v_payer_name
      from public.profiles p
     where p.id = v_order.user_id;
  end if;

  if v_student_paid then
    select jsonb_build_object(
             'bank', r.refund_bank,
             'account', r.refund_account,
             'holder', r.refund_holder,
             'parent_named', r.account_parent_named)
      into v_hint
      from public.refund_requests r
     where r.order_id = p_order_id
       and coalesce(btrim(r.refund_account), '') <> ''
     order by r.account_parent_named, r.id desc
     limit 1;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'order_item_id', oi.id,
           'name', oi.name,
           'live', public.fn_order_item_live(oi.id),
           'revoked', exists (
                        select 1 from public.program_access_grants g where g.order_item_id = oi.id)
                      and not exists (
                        select 1 from public.program_access_grants g
                         where g.order_item_id = oi.id and g.revoked_at is null)
         ) order by oi.id), '[]'::jsonb)
    into v_items
    from public.order_items oi
   where oi.order_id = p_order_id;

  return jsonb_build_object(
    'available', public.fn_manual_refund_available(p_order_id),
    'max_refund', public.fn_refund_max_amount(p_order_id),
    'order_status', v_order.status,
    'paid_at', v_order.paid_at,
    'list_amount', v_order.list_amount,
    'discount_amount', v_order.discount_amount,
    'amount', v_order.amount,
    'payer_name', v_payer_name,
    'student_name', v_student_name,
    'payer_time_zone', v_tz,
    'time_zone_missing', v_tz is null,
    'today_in_payer_zone', case when v_tz is null then null
                                else to_char(public.fn_local_date(now(), v_tz), 'YYYY-MM-DD') end,
    'paid_date_in_payer_zone', case when v_tz is null or v_order.paid_at is null then null
                                    else to_char(public.fn_local_date(v_order.paid_at, v_tz), 'YYYY-MM-DD') end,
    'is_virtual_account', v_virtual,
    'student_paid', v_student_paid,
    'refund_account_hint', v_hint,
    'has_live_pass', exists (
      select 1 from jsonb_array_elements(v_items) e where (e ->> 'live')::boolean),
    'items', v_items
  );
end;
$$;

create or replace function public.fn_manual_refund_reserve(
  p_order_id text,
  p_window_key text,
  p_amount integer,
  p_reason text,
  p_request_date date,
  p_kind text,
  p_method text,
  p_order_item_ids bigint[],
  p_adjusted boolean,
  p_refund_bank text,
  p_refund_account text,
  p_refund_holder text,
  p_fingerprint text
) returns public.manual_refunds
  language plpgsql security definer
  set search_path to 'public', 'pg_temp'
  as $$
declare
  v_order        public.orders;
  v_existing     public.manual_refunds;
  v_tz           text;
  v_reason       text := btrim(p_reason);
  v_bank         text := nullif(btrim(p_refund_bank), '');
  v_account      text := nullif(btrim(p_refund_account), '');
  v_holder       text := nullif(btrim(p_refund_holder), '');
  v_ids          bigint[];
  v_live         bigint[];
  v_virtual      boolean;
  v_parent_named boolean := false;
begin
  if not public.fn_admin_can('refundRequests', 'edit') then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_order_id, 100));

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC010';
  end if;

  select * into v_existing from public.manual_refunds where window_key = p_window_key;
  if found then
    if v_existing.order_id = p_order_id and v_existing.request_fingerprint = p_fingerprint then
      return v_existing;
    end if;
    raise exception '창을 다시 열어 주세요.' using errcode = 'WC141';
  end if;

  if v_order.status not in ('paid', 'refunded') then
    raise exception '매출취소된 주문입니다. 창을 다시 열어 주세요.' using errcode = 'WC142';
  end if;

  if exists (
       select 1
         from public.refund_requests r
        where r.order_id = p_order_id
          and r.status in ('requested', 'reviewing', 'approved', 'processing', 'cash_pending')
          and r.approval_status <> 'rejected')
     or exists (
       select 1
         from public.manual_refunds m
        where m.order_id = p_order_id
          and m.status = 'processing') then
    raise exception '이 주문에 처리 중인 환불 신청이 있습니다. 환불 신청 내역에서 처리해 주세요.' using errcode = 'WC143';
  end if;

  select nullif(btrim(p.time_zone), '') into v_tz
    from public.profiles p
   where p.id = v_order.user_id;
  if v_tz is null then
    raise exception '결제한 회원의 시간대가 없어 수동처리할 수 없습니다.' using errcode = 'WC146';
  end if;

  if p_request_date is null
     or p_request_date > public.fn_local_date(now(), v_tz)
     or (v_order.paid_at is not null and p_request_date < public.fn_local_date(v_order.paid_at, v_tz)) then
    raise exception '오늘보다 뒤의 날이거나 결제일보다 앞선 날은 요청일로 받을 수 없습니다.' using errcode = 'WC147';
  end if;

  if v_reason is null or char_length(v_reason) not between 1 and 200 then
    raise exception '환불 사유는 1자 이상 200자 이하로 적어 주세요.' using errcode = 'WC148';
  end if;

  if p_kind not in ('general', 'legal_guardian_cancel') then
    raise exception '환불 종류를 알 수 없습니다.' using errcode = 'WC149';
  end if;
  if p_method not in ('카드취소', '계좌이체') then
    raise exception '환불 방법을 알 수 없습니다.' using errcode = 'WC149';
  end if;

  if p_amount < 1 then
    raise exception '환불 금액은 1원 이상이어야 합니다.' using errcode = 'WC145';
  end if;

  if p_amount > public.fn_refund_max_amount(p_order_id) then
    raise exception '다른 환불이 먼저 처리되어 최대 환불 금액이 바뀌었습니다. 창을 다시 열어 주세요.' using errcode = 'WC144';
  end if;

  -- 이용권이 남은 항목의 정의는 fn_manual_refund_context 하나만 쓴다.
  v_live := array(
    select (e ->> 'order_item_id')::bigint
      from jsonb_array_elements(public.fn_manual_refund_context(p_order_id) -> 'items') e
     where (e ->> 'live')::boolean
     order by 1);

  if p_kind = 'legal_guardian_cancel' and cardinality(v_live) = 0 then
    raise exception '이용권이 남은 항목이 없어 법정대리인 취소를 할 수 없습니다.' using errcode = 'WC157';
  end if;

  v_ids := array(select distinct i from unnest(coalesce(p_order_item_ids, '{}'::bigint[])) i order by 1);

  if (cardinality(v_live) > 0 and cardinality(v_ids) = 0)
     or exists (
       select 1
         from unnest(v_ids) i
        where not exists (
          select 1
            from public.order_items oi
           where oi.id = i
             and oi.order_id = p_order_id)) then
    raise exception '환불할 항목을 하나 이상 골라 주세요.' using errcode = 'WC150';
  end if;

  if p_kind = 'legal_guardian_cancel' and v_ids is distinct from v_live then
    raise exception '법정대리인 취소는 이용권이 남은 항목을 모두 골라야 합니다.' using errcode = 'WC149';
  end if;

  v_virtual := (v_order.raw -> 'virtualAccount') is not null
    and (v_order.raw -> 'virtualAccount') <> 'null'::jsonb;

  -- 학생이 결제한 주문의 학부모 명의 계좌(REV-02#1)는 fn_manual_refund_context 의 환불 계좌 힌트와 같은 줄을 고른다.
  if v_order.approval_method in ('consent_only', 'self') then
    select r.account_parent_named into v_parent_named
      from public.refund_requests r
     where r.order_id = p_order_id
       and coalesce(btrim(r.refund_account), '') <> ''
     order by r.account_parent_named, r.id desc
     limit 1;
    v_parent_named := coalesce(v_parent_named, false);
  end if;

  if p_method = '카드취소' then
    if v_parent_named then
      raise exception '학부모 명의 계좌는 결제사 취소로 처리할 수 없습니다. 현금 환급으로 처리해 주세요.' using errcode = 'WC152';
    end if;
    if v_virtual and (v_bank is null or v_account is null or v_holder is null) then
      raise exception '가상계좌 결제의 카드취소는 환불 계좌의 은행, 계좌번호, 예금주가 모두 필요합니다.' using errcode = 'WC151';
    end if;
  end if;

  insert into public.manual_refunds (
    order_id, payer_user_id, amount, reason, request_date, refund_kind, refund_method, status,
    order_item_ids, adjusted, refund_bank, refund_account, refund_holder, account_parent_named,
    window_key, request_fingerprint, processed_by, cash_pending_at
  ) values (
    p_order_id, v_order.user_id, p_amount, v_reason, p_request_date, p_kind, p_method,
    case when p_method = '카드취소' then 'processing' else 'cash_pending' end,
    nullif(v_ids, '{}'::bigint[]), coalesce(p_adjusted, false), v_bank, v_account, v_holder, v_parent_named,
    p_window_key, p_fingerprint, auth.uid(),
    case when p_method = '카드취소' then null else now() end
  )
  returning * into v_existing;

  return v_existing;
end;
$$;

create or replace function public.fn_consent_enrollment(p_order_id text)
returns table(
  order_id text,
  status text,
  approval_status text,
  approval_method text,
  amount integer,
  consented_at timestamptz
)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  raise exception 'consent_closed' using errcode = 'WC162';
end;
$$;
