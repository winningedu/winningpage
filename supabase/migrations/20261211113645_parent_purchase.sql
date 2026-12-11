-- 학부모 직접 결제: 학부모가 요금 화면에서 이용자를 고르고(본인 또는 승인된 연결 자녀) 학생 요청 없이 바로 결제할 주문을 만든다.
-- 근거 decisions.md parent-student-payment (1)-1, (1)-2, (1)-3, (3)-1. 2026-12-11.
--
-- 본인 구매 주문(p_user_id = 호출자)은 approval_method='self' 모양이다: user_id = student_profile_id = 학부모, parent_profile_id 없음.
-- 자녀용 주문은 기존 쌍 주문 모양(parent_pays)이고 연결된 자녀에게만 만든다. 쿠폰은 fn_respond_enrollment 가 적용한다.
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
  v_list_amount     integer;
  v_subtotal        integer;
  v_discount_amount integer;
  v_order_id        text;
  v_order_name      text;
  v_first_name      text;
  v_product_count   integer;
begin
  -- 호출자는 학부모 회원이다. 이 함수는 service_role 이 아니라 호출자 토큰으로 부르는 함수라 auth.uid() 를 직접 검사한다.
  if v_caller is null
     or not exists (select 1 from public.profiles p where p.id = v_caller and p.member_type = 'parent') then
    raise exception 'not_parent_member' using errcode = 'WC185';
  end if;

  v_self := p_user_id = v_caller;

  -- 자녀용 주문은 현재 승인된 연결이 있는 자녀에게만 만든다((3)-1).
  if not v_self and not public.fn_is_linked_pair(p_user_id, v_caller) then
    raise exception 'child_not_linked' using errcode = 'WC186';
  end if;

  select array_agg(distinct (i ->> 'product_id')::uuid)
    into v_product_ids
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as i;

  -- 학부모가 본인용으로 살 수 있는 상품은 학습진단과 성장설계뿐이고 쿠폰은 받지 않는다((1)-2).
  if v_self then
    if exists (
      select 1 from public.products p
       where p.id = any (v_product_ids)
         and p.service_key not in ('diagnose', 'growth')
    ) then
      raise exception 'purchase_product_not_allowed' using errcode = 'WC187';
    end if;
    if coalesce(array_length(p_coupon_ids, 1), 0) > 0 then
      raise exception 'purchase_coupon_not_allowed' using errcode = 'WC188';
    end if;
  end if;

  select count(*), sum(coalesce(p.list_price, p.price, 0)), sum(coalesce(p.price, 0))
    into v_product_count, v_list_amount, v_subtotal
    from public.products p
   where p.id = any (v_product_ids)
     and p.is_active = true
     and p.is_orderable = true;

  v_discount_amount := v_list_amount - v_subtotal;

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
  select v_order_id, p.id, p.slug, p.service_key, p.name, coalesce(p.list_price, p.price, 0), coalesce(p.price, 0), 1
    from public.products p
   where p.id = any (v_product_ids)
     and p.is_active = true
     and p.is_orderable = true;

  -- 자녀용 주문은 같은 트랜잭션 안에서 바로 승인한다. 쿠폰 판정과 확정은 학부모 수락과 같은 함수 하나가 맡는다.
  if not v_self then
    perform public.fn_respond_enrollment(v_order_id, true, null, p_coupon_ids);
    select o.discount_amount, o.amount into v_discount_amount, v_subtotal
      from public.orders o where o.id = v_order_id;
  end if;

  return query select v_order_id, v_order_name, v_list_amount, v_discount_amount, v_subtotal;
end;
$$;

revoke all on function public.fn_parent_create_purchase(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.fn_parent_create_purchase(uuid, jsonb, uuid[]) to authenticated;
