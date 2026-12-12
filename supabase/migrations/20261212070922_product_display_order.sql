-- 이용신청 페이지 노출 순서(어드민 PRD-상품-관리, PRD-ORD.1, PRD-ORD.2).

-- 1. 순서 창의 저장. 보낸 카테고리와 카테고리별 상품 목록이 지금 보이는 것(is_active, 추가 이용권 제외)과
-- 다르면 아무것도 쓰지 않고 false 다. 저장끼리는 고정 키 advisory lock 으로 차례를 정한다.
-- 카테고리 순서는 그 카테고리의 모든 상품에 쓰고, 보이는 상품이 없는 카테고리는 지금 순서대로 뒤에 잇는다.
-- 상품 순서는 보낸 상품에만 쓴다.
create function public.fn_admin_save_product_order(p_categories jsonb)
    returns boolean
    language plpgsql
    set search_path to ''
    as $$
declare
  v_sent_count integer := jsonb_array_length(p_categories);
begin
  perform pg_advisory_xact_lock(hashtextextended('product_display_order', 0));

  if v_sent_count <> (select count(distinct c.item ->> 'key') from jsonb_array_elements(p_categories) as c(item))
     or (
       select coalesce(jsonb_object_agg(v.service_key, v.ids), '{}'::jsonb)
         from (
           select p.service_key, jsonb_agg(p.id::text order by p.id::text) as ids
             from public.products p
            where p.is_active and not p.addon_only
            group by p.service_key
         ) v
     ) is distinct from (
       select coalesce(
                jsonb_object_agg(
                  c.item ->> 'key',
                  (select jsonb_agg(u.id order by u.id) from jsonb_array_elements_text(c.item -> 'product_ids') as u(id))
                ),
                '{}'::jsonb)
         from jsonb_array_elements(p_categories) as c(item)
     ) then
    return false;
  end if;

  with sent as (
    select c.item ->> 'key' as service_key, c.ord::integer as position
      from jsonb_array_elements(p_categories) with ordinality as c(item, ord)
  ), rest as (
    select p.service_key,
           (v_sent_count + row_number() over (order by min(p.service_sort_order), min(p.created_at), p.service_key))::integer
             as position
      from public.products p
     where p.service_key not in (select s.service_key from sent s)
     group by p.service_key
  )
  update public.products p
     set service_sort_order = r.position
    from (select * from sent union all select * from rest) r
   where p.service_key = r.service_key;

  update public.products p
     set sort_order = u.ord::integer
    from jsonb_array_elements(p_categories) as c(item),
         jsonb_array_elements_text(c.item -> 'product_ids') with ordinality as u(id, ord)
   where p.id = u.id::uuid;
  return true;
end $$;

-- 2. 패키지 저장도 순서를 정한다. 새로 등록하거나 숨김에서 돌아온 패키지는 그 카테고리 모든 상품의 맨 뒤,
-- 새 카테고리는 카테고리 순서 맨 뒤다. 등록과 숨김 해제는 잠그지 않는다(겹치면 등록일 순).
-- 그 밖은 20261211111436_package_product_components.sql 의 정의 그대로다.
create or replace function public.fn_admin_save_package_product(p_id uuid, p_values jsonb, p_components jsonb, p_create boolean)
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
      is_active, is_orderable, is_recommended, display_starts_on, display_ends_on, tenant_id, sort_order
    ) values (
      p_id, p_id::text, v.service_key, v.service_name, v.service_desc, 
      coalesce(v.service_sort_order, (select coalesce(max(p.service_sort_order), 0) + 1 from public.products p)), v.name,
      v.badge, v.list_price, v.price, v.is_active, v.is_orderable, v.is_recommended, v.display_starts_on,
      v.display_ends_on, v.tenant_id,
      (select coalesce(max(p.sort_order), 0) + 1 from public.products p where p.service_key = v.service_key)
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
    update public.products t
       set sort_order = case
             when v.is_active and not t.is_active
               then (select max(p.sort_order) + 1 from public.products p where p.service_key = t.service_key)
             else t.sort_order
           end,
           name = v.name, badge = v.badge, list_price = v.list_price, price = v.price,
           is_active = v.is_active, is_orderable = v.is_orderable, is_recommended = v.is_recommended,
           display_starts_on = v.display_starts_on, display_ends_on = v.display_ends_on, tenant_id = v.tenant_id
     where t.id = p_id;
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

revoke all on function public.fn_admin_save_product_order(jsonb) from public, anon, authenticated;
grant execute on function public.fn_admin_save_product_order(jsonb) to service_role;
