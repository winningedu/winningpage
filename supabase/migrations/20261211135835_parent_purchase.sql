-- 학부모 직접 결제: 학부모가 요금 화면에서 이용자를 고르고(본인 또는 승인된 연결 자녀) 학생 요청 없이 바로 결제할 주문을 만든다.
-- 근거 decisions.md parent-student-payment (1)-1, (1)-2, (1)-3, (3)-1. 2026-12-11.
--
-- 본인 구매 주문(p_user_id = 호출자)은 approval_method='self' 모양이다: user_id = student_profile_id = 학부모, parent_profile_id 없음.
-- 자녀용 주문은 기존 쌍 주문 모양(parent_pays)이고 연결된 자녀에게만 만든다. 쿠폰은 fn_respond_enrollment 가 적용한다.
-- 상품 검증은 fn_request_enrollment 와 같은 코드(WC067, WC068, WC064, WC065, WC001)를 쓰고, 금액은 상품 행에서 서버가 구한다.
-- 새 오류 코드: WC185 호출자가 학부모 회원이 아님, WC186 연결된 자녀가 아님, WC187 본인 구매에 허용되지 않은 상품, WC188 본인 구매에 쿠폰.
-- 확장만 한다: 기존 함수와 제약은 건드리지 않는다.

create or replace function public.fn_parent_create_purchase(p_user_id uuid, p_items jsonb, p_coupon_ids uuid[] default null)
returns table(order_id text, order_name text, list_amount integer, discount_amount integer, amount integer)
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_caller          uuid := auth.uid();
  v_self            boolean;
  v_product_ids     uuid[];
  v_product_count   integer;
  v_list_amount     integer;
  v_subtotal        integer;
  v_discount_amount integer;
  v_order_id        text;
  v_order_name      text;
  v_first_name      text;
  v_prod            record;
  v_addon           record;
begin
  -- 호출자는 학부모 회원이다. 이 함수는 service_role 이 아니라 호출자 토큰으로 부르는 함수라 auth.uid() 를 직접 검사한다.
  if v_caller is null
     or not exists (select 1 from public.profiles p where p.id = v_caller and p.member_type = 'parent') then
    raise exception 'not_parent_member' using errcode = 'WC185';
  end if;

  -- 이용자가 비면 v_self 가 null 이 되어 본인 구매 검사를 건너뛰므로 먼저 막는다.
  if p_user_id is null then
    raise exception 'child_not_linked' using errcode = 'WC186';
  end if;

  v_self := p_user_id = v_caller;

  -- 자녀용 주문은 현재 승인된 연결이 있는 자녀에게만 만든다((3)-1).
  if not v_self and not public.fn_is_linked_pair(p_user_id, v_caller) then
    raise exception 'child_not_linked' using errcode = 'WC186';
  end if;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items_selected' using errcode = 'WC054';
  end if;

  -- 같은 이용자의 동시 요청을 직렬화한다(fn_request_enrollment 와 같은 축, 이용자 기준).
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 101));

  select array_agg((i ->> 'product_id')::uuid)
    into v_product_ids
    from jsonb_array_elements(p_items) as i;

  -- 판매 중이고 주문할 수 있는 상품만, 같은 상품은 한 번만 받는다.
  select count(*) into v_product_count
    from public.products p
   where p.id = any (v_product_ids)
     and p.is_active = true
     and p.is_orderable = true;

  if v_product_count is distinct from array_length(v_product_ids, 1)
     or v_product_count is distinct from (select count(distinct x) from unnest(v_product_ids) x) then
    raise exception 'invalid_products' using errcode = 'WC056';
  end if;

  -- 학부모가 본인용으로 살 수 있는 상품은 학습진단과 성장설계뿐이고 쿠폰은 받지 않는다((1)-2).
  -- service_key 만이 아니라 부여될 program_key(번들이면 bundle_items 행별)도 두 서비스 안이어야 한다.
  if v_self then
    if exists (
      select 1 from public.products p
       where p.id = any (v_product_ids)
         and (
           p.service_key not in ('diagnose', 'growth')
           or (not exists (select 1 from public.bundle_items bi where bi.product_id = p.id)
               and coalesce(p.program_key, '') not in ('diagnose', 'growth'))
           or exists (select 1 from public.bundle_items bi
                       where bi.product_id = p.id and bi.program_key not in ('diagnose', 'growth'))
         )
    ) then
      raise exception 'purchase_product_not_allowed' using errcode = 'WC187';
    end if;
    if coalesce(array_length(p_coupon_ids, 1), 0) > 0 then
      raise exception 'purchase_coupon_not_allowed' using errcode = 'WC188';
    end if;
  end if;

  -- 기관 한정 상품은 자녀와 학부모 중 한쪽이 그 기관에 속하면 살 수 있고, 판매가 끝난 상품은 막는다.
  for v_prod in
    select p.tenant_id, p.sale_ends_at, p.display_ends_on
      from public.products p
     where p.id = any (v_product_ids)
       and (p.tenant_id is not null or p.sale_ends_at is not null or p.display_ends_on is not null)
  loop
    if v_prod.tenant_id is not null
       and not public.fn_tenant_matches(v_prod.tenant_id, p_user_id, case when v_self then null else v_caller end) then
      raise exception 'product_org_mismatch' using errcode = 'WC064';
    end if;

    if v_prod.sale_ends_at is not null and now() >= v_prod.sale_ends_at then
      raise exception 'product_sale_ended' using errcode = 'WC065';
    end if;

    -- 마감 일자는 신청하는 사람(학부모)에게 저장된 시간대의 오늘과 비교한다, 당일은 막지 않는다.
    if v_prod.display_ends_on is not null
       and public.fn_local_date(now(), (select pr.time_zone from public.profiles pr where pr.id = v_caller))
           > v_prod.display_ends_on then
      raise exception 'product_sale_ended' using errcode = 'WC065';
    end if;
  end loop;

  -- 추가 이용권(addon_only)은 같은 program_key 의 살아있는 부여가 있는 이용자만 주문하고 수량 1~10, 그 외 상품은 수량 1 만 허용한다.
  for v_addon in
    select p.addon_only, p.program_key,
           coalesce((it ->> 'quantity')::integer, 1) as quantity
      from jsonb_array_elements(p_items) as it
      join public.products p on p.id = (it ->> 'product_id')::uuid
  loop
    if v_addon.addon_only and not exists (
      select 1 from public.program_access_grants g
       where g.profile_id  = p_user_id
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

  select sum(coalesce(p.list_price, p.price, 0) * coalesce((it ->> 'quantity')::integer, 1)),
         sum(coalesce(p.price, 0) * coalesce((it ->> 'quantity')::integer, 1))
    into v_list_amount, v_subtotal
    from jsonb_array_elements(p_items) as it
    join public.products p on p.id = (it ->> 'product_id')::uuid;

  v_discount_amount := v_list_amount - v_subtotal;

  if v_subtotal <= 0 or v_discount_amount < 0 then
    raise exception 'invalid_amount' using errcode = 'WC001';
  end if;

  -- 대표 상품은 카탈로그 표시 순서로 정해 결정적으로 만든다.
  select p.name into v_first_name
    from public.products p
   where p.id = any (v_product_ids)
   order by p.service_sort_order, p.sort_order
   limit 1;

  v_order_name := case when v_product_count > 1
                    then v_first_name || ' 외 ' || (v_product_count - 1) || '건'
                    else v_first_name
                  end;

  v_order_id := 'order_' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
                 || '_' || substr(md5(random()::text || clock_timestamp()::text), 1, 8);

  -- 본인 구매는 만들자마자 승인이다. 자녀용은 승인 대기로 만든 뒤 아래에서 fn_respond_enrollment 가 쿠폰을 적용하며 승인한다.
  insert into public.orders (
    id, user_id, student_profile_id, parent_profile_id, status, order_name,
    list_amount, discount_amount, amount, customer_email,
    approval_method, approval_status, responded_at
  ) values (
    v_order_id, v_caller, p_user_id, case when v_self then null else v_caller end, 'pending', v_order_name,
    v_list_amount, v_discount_amount, v_subtotal,
    (select u.email from auth.users u where u.id = v_caller),
    case when v_self then 'self' else 'parent_pays' end,
    case when v_self then 'approved' else 'requested' end,
    case when v_self then now() end
  );

  insert into public.order_items (order_id, product_id, product_slug, service_key, name, list_price, price, quantity)
  select v_order_id, p.id, p.slug, p.service_key, p.name,
         coalesce(p.list_price, p.price, 0), coalesce(p.price, 0), coalesce((it ->> 'quantity')::integer, 1)
    from jsonb_array_elements(p_items) as it
    join public.products p on p.id = (it ->> 'product_id')::uuid;

  -- 자녀용 주문은 같은 트랜잭션 안에서 바로 승인한다. 쿠폰 판정과 확정은 학부모 수락과 같은 함수 하나가 맡는다.
  if not v_self then
    perform public.fn_respond_enrollment(v_order_id, true, null, p_coupon_ids);

    -- 같은 이용자의 다른 열린 요청 중 이번에 산 서비스와 겹치는 것은 대체한다(fn_parent_create_enrollment 와 같은 규칙).
    -- 그대로 두면 그 요청이 나중에 따로 승인되어 같은 서비스가 두 번 결제된다.
    update public.orders o
       set approval_status        = 'superseded',
           superseded_by_order_id = v_order_id,
           status                 = 'canceled',
           responded_at           = now()
     where o.student_profile_id = p_user_id
       and o.status = 'pending'
       and o.approval_status = 'requested'
       and o.id <> v_order_id
       and exists (
         select 1 from public.order_items oi
          where oi.order_id = o.id
            and oi.service_key in (
              select distinct p.service_key
                from public.products p
               where p.id = any (v_product_ids)
            )
       );

    select o.discount_amount, o.amount into v_discount_amount, v_subtotal
      from public.orders o where o.id = v_order_id;
  end if;

  return query select v_order_id, v_order_name, v_list_amount, v_discount_amount, v_subtotal;
end;
$$;

revoke all on function public.fn_parent_create_purchase(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.fn_parent_create_purchase(uuid, jsonb, uuid[]) to authenticated;
