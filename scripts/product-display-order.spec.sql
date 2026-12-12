-- =====================================================================
-- 이용신청 페이지 노출 순서 SQL 스펙 (fn_admin_save_product_order, 패키지 상품 순서)
-- 정본: 어드민 PRD-상품-관리 "이용신청 페이지의 노출 순서"(PRD-ORD.1, PRD-ORD.2)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/product-display-order.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터져 psql 이 비정상 종료한다.
-- =====================================================================
begin;

create function pg_temp.expect_text(t text, got text, want text) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

-- 비교는 지금 보이는 전체 목록과 하므로 다른 상품은 트랜잭션 안에서 숨긴다.
update public.products set is_active = false;
delete from public.products p
 where not exists (select 1 from public.order_items i where i.product_id = p.id);
update public.products set service_sort_order = 0;

insert into public.products
  (id, service_key, service_name, name, slug, list_price, price, service_sort_order, sort_order, is_active, is_orderable, addon_only)
select ('00000000-0000-4000-8000-0000000000' || v.tail)::uuid, v.key, v.key, 'ord ' || v.tail, 'ord-' || v.tail,
       1000, 1000, v.cat, v.pos, v.active, v.orderable, v.addon
  from (values
    ('a1', 'za', 5, 1, true, true, false),
    ('a2', 'za', 5, 2, true, false, false),
    ('a3', 'za', 5, 70, false, false, false),
    ('a9', 'za', 5, 90, true, true, true),
    ('b1', 'zb', 7, 4, true, true, false),
    ('c1', 'zc', 3, 8, false, false, false),
    ('d1', 'zd', 2, 90, true, true, true)
  ) as v(tail, key, cat, pos, active, orderable, addon);

create function pg_temp.id(tail text) returns text
language sql as $$ select '00000000-0000-4000-8000-0000000000' || tail $$;

create function pg_temp.cat(p_key text, variadic tails text[]) returns jsonb
language sql as $$
  select jsonb_build_object('key', p_key,
    'product_ids', (select jsonb_agg(pg_temp.id(t) order by ord) from unnest(tails) with ordinality u(t, ord)))
$$;

-- 상품 꼬리:카테고리 순서/상품 순서
create function pg_temp.state() returns text
language sql as $$
  select string_agg(format('%s:%s/%s', right(id::text, 2), service_sort_order, sort_order), ' ' order by id)
    from public.products where slug like 'ord-%'
$$;

create temp table before_state as select pg_temp.state() as s;

select pg_temp.expect_text('PRD-ORD.2 카테고리가 빠지면 false',
  public.fn_admin_save_product_order(jsonb_build_array(pg_temp.cat('za', 'a1', 'a2')))::text, 'false');
select pg_temp.expect_text('PRD-ORD.2 상품이 빠지면 false',
  public.fn_admin_save_product_order(jsonb_build_array(pg_temp.cat('zb', 'b1'), pg_temp.cat('za', 'a1')))::text, 'false');
select pg_temp.expect_text('PRD-ORD.2 숨김 상품을 보내면 false',
  public.fn_admin_save_product_order(jsonb_build_array(pg_temp.cat('zb', 'b1'), pg_temp.cat('za', 'a1', 'a2', 'a3')))::text, 'false');
select pg_temp.expect_text('PRD-ORD.2 상품이 다른 카테고리에 있으면 false',
  public.fn_admin_save_product_order(jsonb_build_array(pg_temp.cat('zb', 'b1', 'a2'), pg_temp.cat('za', 'a1')))::text, 'false');
select pg_temp.expect_text('PRD-ORD.2 같은 상품을 두 번 보내면 false',
  public.fn_admin_save_product_order(jsonb_build_array(pg_temp.cat('zb', 'b1'), pg_temp.cat('za', 'a1', 'a2', 'a2')))::text, 'false');
select pg_temp.expect_text('PRD-ORD.2 어긋나면 아무것도 쓰지 않는다', pg_temp.state(), (select s from before_state));

select pg_temp.expect_text('PRD-ORD.1 보이는 목록이 같으면 저장한다',
  public.fn_admin_save_product_order(jsonb_build_array(pg_temp.cat('zb', 'b1'), pg_temp.cat('za', 'a2', 'a1')))::text, 'true');
-- zb 1, za 2 이고 보이는 상품이 없는 zd(2), zc(3)는 지금 순서대로 3, 4 다.
select pg_temp.expect_text('PRD-ORD.1 카테고리는 모든 상품에, 상품 순서는 보이는 상품에만 쓴다', pg_temp.state(),
  'a1:2/2 a2:2/1 a3:2/70 a9:2/90 b1:1/1 c1:4/8 d1:3/90');

-- 패키지: 등록과 숨김 해제는 그 카테고리 맨 뒤다. 새 카테고리는 카테고리 순서 맨 뒤다.
insert into public.programs (program_key, name) values ('ord-pkg', 'ord-pkg') on conflict (program_key) do nothing;
create function pg_temp.save_package(tail text, p_key text, p_category_order int, p_active boolean, p_create boolean) returns text
language sql as $$
  select public.fn_admin_save_package_product(
    pg_temp.id(tail)::uuid,
    jsonb_build_object('service_key', p_key, 'service_name', p_key, 'service_desc', null,
      'service_sort_order', p_category_order, 'name', 'ord ' || tail, 'badge', null, 'list_price', 1000, 'price', 1000,
      'is_active', p_active, 'is_orderable', p_active, 'is_recommended', false,
      'display_starts_on', null, 'display_ends_on', null, 'tenant_id', null),
    jsonb_build_array(jsonb_build_object('program_key', 'ord-pkg', 'component_product_id', null,
      'duration_months', 1, 'session_quota', null, 'validity_days', null, 'list_price', 1000)),
    p_create)::text
$$;
create function pg_temp.pkg(tail text) returns text
language sql as $$
  select format('%s/%s', service_sort_order, sort_order) from public.products where id = pg_temp.id(tail)::uuid
$$;
update public.products set slug = id::text where slug like 'ord-%';

select pg_temp.expect_text('PRD-ORD.1 있는 카테고리에 패키지를 등록한다', pg_temp.save_package('e1', 'za', 2, true, true), 'true');
select pg_temp.expect_text('PRD-ORD.1 새 패키지는 숨김과 추가 이용권을 포함한 그 카테고리 맨 뒤다', pg_temp.pkg('e1'), '2/91');
select pg_temp.expect_text('PRD-ORD.1 새 카테고리에 패키지를 등록한다', pg_temp.save_package('e2', 'ze', null, true, true), 'true');
select pg_temp.expect_text('PRD-ORD.1 새 카테고리는 카테고리 순서 맨 뒤다', pg_temp.pkg('e2'), '5/1');
select pg_temp.expect_text('PRD-ORD.1 숨긴다', pg_temp.save_package('e1', 'za', 2, false, false), 'true');
update public.products set sort_order = 1 where id = pg_temp.id('e1')::uuid;
select pg_temp.expect_text('PRD-ORD.1 숨긴 채 고치면 순서를 두고', pg_temp.save_package('e1', 'za', 2, false, false) || ' ' || pg_temp.pkg('e1'), 'true 2/1');
select pg_temp.expect_text('PRD-ORD.1 숨김을 푼다', pg_temp.save_package('e1', 'za', 2, true, false), 'true');
select pg_temp.expect_text('PRD-ORD.1 숨김에서 돌아온 패키지는 그 카테고리 맨 뒤다', pg_temp.pkg('e1'), '2/91');
select pg_temp.expect_text('PRD-ORD.1 판매 중인 패키지를 고치면 순서를 둔다', pg_temp.save_package('e1', 'za', 2, true, false) || ' ' || pg_temp.pkg('e1'), 'true 2/91');

select pg_temp.expect_text('anon, authenticated 는 실행하지 못한다',
  (select bool_or(has_function_privilege(r, 'public.fn_admin_save_product_order(jsonb)', 'execute'))::text
     from unnest(array['anon', 'authenticated']) r), 'false');

rollback;
