-- 노출 마감 일자(products.display_ends_on)가 지난 상품은 새 신청을 받지 않는다(어드민 PRD-04#7.2).
-- 신청을 만드는 두 함수만 본다. 승인과 결제는 보지 않는다(PRD-04#7.3). 오류 코드는 판매 마감과 같은 WC065 다.
-- 본문은 20261211102642 의 정의에서 마감 일자 검사만 더했다. 시그니처가 같아 권한, SECURITY DEFINER, search_path 는 이어진다.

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
  -- api/request-enrollment.js) 그래도 tenant_id/sale_ends_at 은
  -- 여기서 products 를 직접 조회해 재검증한다.
  for v_prod in
    select p.id as product_id, p.tenant_id, p.sale_ends_at, p.display_ends_on
      from public.products p
     where p.id in (
       select (it ->> 'product_id')::uuid
         from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as it
     )
       and (p.tenant_id is not null or p.sale_ends_at is not null or p.display_ends_on is not null)
  loop
    if v_prod.tenant_id is not null
       and not public.fn_tenant_matches(
             v_prod.tenant_id, p_student_profile_id, p_parent_profile_id) then
      raise exception 'product_org_mismatch' using errcode = 'WC064';
    end if;

    if v_prod.sale_ends_at is not null and now() >= v_prod.sale_ends_at then
      raise exception 'product_sale_ended' using errcode = 'WC065';
    end if;

    -- 마감 일자는 신청하는 사람에게 저장된 시간대의 오늘과 비교한다. 당일 포함 여부는 정해지지 않아(PRD-Q86) 당일은 막지 않는다.
    if v_prod.display_ends_on is not null
       and public.fn_local_date(now(), (select pr.time_zone from public.profiles pr where pr.id = p_student_profile_id))
           > v_prod.display_ends_on then
      raise exception 'product_sale_ended' using errcode = 'WC065';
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

CREATE OR REPLACE FUNCTION "public"."fn_parent_create_enrollment"("p_original_order_id" "text", "p_items" "jsonb") RETURNS TABLE("order_id" "text", "amount" integer, "discount_amount" integer)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_order           public.orders;
  v_product_ids     uuid[];
  v_product_count   integer;
  v_list_amount     integer;
  v_subtotal        integer;
  v_discount_amount integer;
  v_new_order_id    text;
  v_order_name      text;
  v_first_name      text;
  v_prod            record;
begin
  select * into v_order from public.orders where id = p_original_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'WC051';
  end if;

  if v_order.parent_profile_id is distinct from auth.uid() then
    raise exception 'not_order_parent' using errcode = 'WC052';
  end if;

  -- 이 함수는 "미응답 요청"만 대체한다, 원래 요청이 이미 승인/반려/
  -- superseded 등으로 종결됐으면 대체 불가.
  if v_order.approval_status <> 'requested' or v_order.status <> 'pending' then
    raise exception 'order_not_pending_for_override' using errcode = 'WC053';
  end if;

  -- 학생이 결제를 시작한 주문은 상품을 바꿔 대체할 수 없다(사용자 결정 2026-12-07). confirm-payment 가 토스를 부르기 전에
  -- fn_claim_order_payment 로 같은 주문 행을 잠그고 payment_started_at 을 남긴다. 이 함수는 위에서 같은 행을 잠갔으므로
  -- 둘은 직렬이다: 표시가 먼저면 여기서 막히고, 대체가 먼저면 그쪽 claim 이 not_approved 로 거절돼 토스를 부르지 않는다.
  -- 표시가 fn_order_payment_hold_interval 보다 오래됐으면 서버가 죽어 못 지운 것으로 보고 무시한다.
  if v_order.payment_started_at is not null
     and v_order.payment_started_at > now() - public.fn_order_payment_hold_interval() then
    raise exception 'payment_in_progress' using errcode = 'WC060';
  end if;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items_selected' using errcode = 'WC054';
  end if;

  -- 쌍 재검증, sql/71 WC042 판정 로직과 동일 헬퍼 재사용.
  if not public.fn_is_linked_pair(v_order.student_profile_id, auth.uid()) then
    raise exception 'pair_not_linked' using errcode = 'WC055';
  end if;

  select array_agg(distinct (i ->> 'product_id')::uuid)
    into v_product_ids
    from jsonb_array_elements(p_items) as i;

  select count(*), sum(coalesce(p.list_price, p.price, 0)), sum(coalesce(p.price, 0))
    into v_product_count, v_list_amount, v_subtotal
    from public.products p
   where p.id = any (v_product_ids)
     and p.is_active = true
     and p.is_orderable = true;

  if v_product_count is distinct from array_length(v_product_ids, 1) then
    raise exception 'invalid_products' using errcode = 'WC056';
  end if;

  -- 추가 이용권은 학생 요청을 그대로 승인하는 경로로만 결제한다. 학부모
  -- 대체 구성에는 낼 수 없다.
  if exists (
    select 1 from public.products p
     where p.id = any (v_product_ids) and p.addon_only
  ) then
    raise exception 'addon_requires_live_grant' using errcode = 'WC067';
  end if;

  -- 신규(2026-09-01), org 한정 상품 서버 검증(fn_request_enrollment 와
  -- 동일 축). 이 경로의 학부모는 auth.uid(), 학생은 v_order.student_
  -- profile_id.
  for v_prod in
    select p.id as product_id, p.tenant_id, p.sale_ends_at, p.display_ends_on
      from public.products p
     where p.id = any (v_product_ids)
       and (p.tenant_id is not null or p.sale_ends_at is not null or p.display_ends_on is not null)
  loop
    if v_prod.tenant_id is not null
       and not public.fn_tenant_matches(
             v_prod.tenant_id, v_order.student_profile_id, auth.uid()) then
      raise exception 'product_org_mismatch' using errcode = 'WC064';
    end if;

    if v_prod.sale_ends_at is not null and now() >= v_prod.sale_ends_at then
      raise exception 'product_sale_ended' using errcode = 'WC065';
    end if;

    -- 마감 일자는 신청하는 사람에게 저장된 시간대의 오늘과 비교한다. 당일 포함 여부는 정해지지 않아(PRD-Q86) 당일은 막지 않는다.
    if v_prod.display_ends_on is not null
       and public.fn_local_date(now(), (select pr.time_zone from public.profiles pr where pr.id = auth.uid()))
           > v_prod.display_ends_on then
      raise exception 'product_sale_ended' using errcode = 'WC065';
    end if;
  end loop;

  v_discount_amount := v_list_amount - v_subtotal;

  -- list_price < price 인 상품 데이터가 섞이면 discount_amount 가 음수가
  -- 될 수 있다, 그대로 두면 아래 INSERT 가 orders_discount_amount_check
  -- (sql/58, discount_amount >= 0)에 걸려 처리되지 않은 raw 23514 로
  -- 죽는다. WC001 을 재사용해(v_subtotal <= 0 과 같은 금액 무결성 오류)
  -- 여기서 먼저 명시적으로 거부한다.
  if v_subtotal <= 0 or v_discount_amount < 0 then
    raise exception 'invalid_amount' using errcode = 'WC001';
  end if;

  v_new_order_id := 'order_' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
                     || '_' || substr(md5(random()::text || clock_timestamp()::text), 1, 8);

  -- p.id 는 랜덤 UUID 라 order by p.id 로는 매번 다른 상품이 "대표"로
  -- 뽑힌다, 카탈로그 표시 순서(src/lib/products.ts PRODUCT_COLUMNS 와
  -- 동일한 service_sort_order, sort_order)로 정렬해 결정적으로 만든다.
  select p.name into v_first_name
    from public.products p
   where p.id = any (v_product_ids)
     and p.is_active = true
     and p.is_orderable = true
   order by p.service_sort_order, p.sort_order
   limit 1;

  v_order_name := case when v_product_count > 1
                    then coalesce(v_first_name, '위닝에듀 서비스') || ' 외 ' || (v_product_count - 1) || '건'
                    else coalesce(v_first_name, '위닝에듀 서비스')
                  end;

  -- 새 주문, 학부모 본인이 결제 주체로서 직접 만드는 주문이라 스스로
  -- 승인 대기시킬 이유가 없다(refund_requests_parent_auto_approve_check
  -- 와 같은 선례, 본인 신청은 즉시 approved). responded_at 도 함께
  -- 세팅해야 orders_responded_at_pairing_check 를 통과한다. 쿠폰은 받지
  -- 않는다(coupon_id NULL, 범위 밖).
  insert into public.orders (
    id, user_id, student_profile_id, parent_profile_id, status, order_name,
    list_amount, discount_amount, amount, customer_email,
    approval_status, responded_at
  ) values (
    v_new_order_id, auth.uid(), v_order.student_profile_id, auth.uid(), 'pending', v_order_name,
    v_list_amount, v_discount_amount, v_subtotal, v_order.customer_email,
    'approved', now()
  );

  insert into public.order_items (order_id, product_id, product_slug, service_key, name, list_price, price, quantity)
  select
    v_new_order_id,
    p.id,
    p.slug,
    p.service_key,
    p.name,
    coalesce(p.list_price, p.price, 0),
    coalesce(p.price, 0),
    1
  from public.products p
  where p.id = any (v_product_ids)
    and p.is_active = true
    and p.is_orderable = true;

  -- 원래 요청 종결, reject_reason 은 세팅하지 않는다(NULL 유지, 위 1)절
  -- CHECK 근거). status 는 canceled 로 내려 orders_approval_before_
  -- payment_check 를 통과시킨다.
  update public.orders
     set approval_status         = 'superseded',
         superseded_by_order_id  = v_new_order_id,
         status                  = 'canceled',
         responded_at            = now()
   where id = p_original_order_id;

  -- 형제 요청 대체, sql/76 이 학생당 여러 서비스에 걸친 동시 열린 요청을
  -- 허용해서, 이번에 선택한 서비스와 겹치는 다른 열린 요청을 안 건드리면
  -- 그 요청이 나중에 독립적으로 승인될 때 같은 서비스가 중복 결제된다.
  update public.orders o
     set approval_status        = 'superseded',
         superseded_by_order_id = v_new_order_id,
         status                 = 'canceled',
         responded_at           = now()
   where o.student_profile_id = v_order.student_profile_id
     and o.status = 'pending'
     and o.approval_status = 'requested'
     and o.id <> p_original_order_id
     and exists (
       select 1 from public.order_items oi
        where oi.order_id = o.id
          and oi.service_key in (
            select distinct p.service_key
              from public.products p
             where p.id = any (v_product_ids)
               and p.is_active = true
               and p.is_orderable = true
          )
     );

  return query select v_new_order_id, v_subtotal, v_discount_amount;
end;
$$;
