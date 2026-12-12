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
