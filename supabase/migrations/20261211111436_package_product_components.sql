-- 어드민 패키지 상품 등록과 수정(PRD-04#5, #11, PRD-01#9.2).

-- 1. 구성이 가리키는 상품과 고른 순서. 이 칸이 생기기 전의 패키지 구성은 둘 다 null 이다.
alter table public.bundle_items add column component_product_id uuid references public.products (id) on delete set null;
alter table public.bundle_items add column sort_order integer;

-- 2. 상품 행과 구성을 한 트랜잭션으로 저장한다.
-- 새로 만들 때 같은 id 가 있으면, 고칠 때 id 가 패키지 상품이 아니면 아무것도 쓰지 않고 false 다.
-- 고치기는 상품 행을 잠근 뒤 구성을 통째로 바꾼다. 이미 판 주문은 order_items.entitlement_snapshot 을 쓴다.
create function public.fn_admin_save_package_product(p_id uuid, p_values jsonb, p_components jsonb, p_create boolean)
    returns boolean
    language plpgsql
    set search_path to ''
    as $$
declare
  v public.products;
begin
  if coalesce(jsonb_array_length(p_components), 0) = 0 then
    raise exception using errcode = 'invalid_parameter_value', message = 'package needs components';
  end if;
  v := jsonb_populate_record(null::public.products, p_values);
  if p_create then
    insert into public.products (
      id, slug, service_key, service_name, service_desc, service_sort_order, name, badge, list_price, price,
      is_active, is_orderable, is_recommended, display_starts_on, display_ends_on, tenant_id
    ) values (
      p_id, p_id::text, v.service_key, v.service_name, v.service_desc, coalesce(v.service_sort_order, 99), v.name,
      v.badge, v.list_price, v.price, v.is_active, v.is_orderable, v.is_recommended, v.display_starts_on,
      v.display_ends_on, v.tenant_id
    )
    on conflict (id) do nothing;
    if not found then
      return false;
    end if;
  else
    perform 1
       from public.products p
      where p.id = p_id
        and exists (select 1 from public.bundle_items b where b.product_id = p.id)
        for update;
    if not found then
      return false;
    end if;
    update public.products
       set name = v.name, badge = v.badge, list_price = v.list_price, price = v.price,
           is_active = v.is_active, is_orderable = v.is_orderable, is_recommended = v.is_recommended,
           display_starts_on = v.display_starts_on, display_ends_on = v.display_ends_on, tenant_id = v.tenant_id
     where id = p_id;
    delete from public.bundle_items where product_id = p_id;
  end if;

  insert into public.bundle_items (
    product_id, program_key, duration_months, session_quota, validity_days, list_price, component_product_id, sort_order
  )
  select p_id, c.item ->> 'program_key', (c.item ->> 'duration_months')::integer, (c.item ->> 'session_quota')::integer,
         (c.item ->> 'validity_days')::integer, (c.item ->> 'list_price')::integer,
         (c.item ->> 'component_product_id')::uuid, c.ord::integer
    from jsonb_array_elements(p_components) with ordinality as c(item, ord);
  return true;
end $$;
