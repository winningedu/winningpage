-- =====================================================================
-- 패키지 상품 저장 SQL 스펙 (fn_admin_save_package_product)
-- 정본: 어드민 PRD-04#1.5, #5, #11, PRD-01#9.2
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/package-product.spec.sql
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

insert into public.programs (program_key, name)
select k, k from unnest(array['pkg-a', 'pkg-b', 'pkg-c']) k
on conflict (program_key) do nothing;

insert into public.products
  (id, service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('00000000-0000-4000-8000-0000000000a1', 'zp', 'spec', 'pkg single a', 'pkg-single-a', 'pkg-a', 10000, 10000, null, 1, 30),
  ('00000000-0000-4000-8000-0000000000b1', 'zp', 'spec', 'pkg single b', 'pkg-single-b', 'pkg-b', 25000, 25000, 1, null, null),
  ('00000000-0000-4000-8000-0000000000c1', 'zp', 'spec', 'pkg single c', 'pkg-single-c', 'pkg-c', 5000, 5000, 1, 2, null);

create function pg_temp.pkg_values(p_name text, p_list int, p_price int) returns jsonb
language sql as $$
  select jsonb_build_object(
    'service_key', 'zp', 'service_name', 'spec', 'service_desc', null, 'service_sort_order', 3,
    'name', p_name, 'badge', null, 'list_price', p_list, 'price', p_price,
    'is_active', true, 'is_orderable', true, 'is_recommended', false,
    'display_starts_on', null, 'display_ends_on', null, 'tenant_id', null)
$$;

create function pg_temp.component(p_key text, p_product uuid, p_months int, p_sessions int, p_days int, p_list int) returns jsonb
language sql as $$
  select jsonb_build_object(
    'program_key', p_key, 'component_product_id', p_product, 'duration_months', p_months,
    'session_quota', p_sessions, 'validity_days', p_days, 'list_price', p_list)
$$;

create function pg_temp.parts(p_id uuid) returns text
language sql as $$
  select string_agg(
    format('%s:%s:%s/%s/%s:%s', b.sort_order, right(b.component_product_id::text, 2),
      coalesce(b.duration_months::text, '-'), coalesce(b.session_quota::text, '-'),
      coalesce(b.validity_days::text, '-'), b.list_price),
    ',' order by b.sort_order)
    from public.bundle_items b where b.product_id = p_id
$$;

-- 고른 순서는 b, a 다.
select pg_temp.expect_text('PRD-04#5 새 패키지를 저장한다',
  public.fn_admin_save_package_product(
    '00000000-0000-4000-8000-0000000000f1', pg_temp.pkg_values('spec 패키지', 9900, 9900),
    jsonb_build_array(
      pg_temp.component('pkg-b', '00000000-0000-4000-8000-0000000000b1', 1, null, null, 25000),
      pg_temp.component('pkg-a', '00000000-0000-4000-8000-0000000000a1', null, 1, 30, 0)),
    true)::text, 'true');
select pg_temp.expect_text('PRD-01#9.2 구성 상품 id 와 고른 순서를 저장한다',
  pg_temp.parts('00000000-0000-4000-8000-0000000000f1'), '1:b1:1/-/-:25000,2:a1:-/1/30:0');
select pg_temp.expect_text('패키지 상품 행은 서비스 이용 조건이 없다',
  (select format('%s %s %s %s %s', slug = id::text, coalesce(program_key, '-'), coalesce(duration_months::text, '-'),
                 coalesce(session_quota::text, '-'), coalesce(validity_days::text, '-'))
     from public.products where id = '00000000-0000-4000-8000-0000000000f1'), 't - - - -');
select pg_temp.expect_text('같은 id 로 다시 저장하면 쓰지 않고 false',
  public.fn_admin_save_package_product(
    '00000000-0000-4000-8000-0000000000f1', pg_temp.pkg_values('다른 이름', 100000, 100000),
    jsonb_build_array(pg_temp.component('pkg-c', '00000000-0000-4000-8000-0000000000c1', 1, 2, null, 5000)),
    true)::text, 'false');
select pg_temp.expect_text('다시 저장해도 구성은 그대로다',
  pg_temp.parts('00000000-0000-4000-8000-0000000000f1'), '1:b1:1/-/-:25000,2:a1:-/1/30:0');

-- 구성 하나가 틀리면 상품도 남지 않는다.
do $$
begin
  perform public.fn_admin_save_package_product(
    '00000000-0000-4000-8000-0000000000f2', pg_temp.pkg_values('깨진 패키지', 9900, 9900),
    jsonb_build_array(pg_temp.component('pkg-a', '00000000-0000-4000-8000-0000000000a1', null, null, null, 1000)),
    true);
  raise exception '[FAIL] 이용기간과 횟수가 모두 없는 구성이 저장됐다';
exception when check_violation then
  raise notice '[PASS] 이용기간과 횟수가 모두 없는 구성은 거절';
end $$;
select pg_temp.expect_text('원자성: 상품 행도 남지 않는다',
  (select count(*)::text from public.products where id = '00000000-0000-4000-8000-0000000000f2'), '0');

do $$
begin
  perform public.fn_admin_save_package_product(
    '00000000-0000-4000-8000-0000000000f3', pg_temp.pkg_values('빈 패키지', 9900, 9900), '[]'::jsonb, true);
  raise exception '[FAIL] 구성 없는 패키지가 저장됐다';
exception when invalid_parameter_value then
  raise notice '[PASS] 구성 없는 패키지는 거절';
end $$;

-- PRD-04#1.5: 산 뒤에 고쳐도 산 때의 가격과 구성이 그대로다.
select pg_temp.expect_text('고치기 전 주문', 'ok', 'ok');
do $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pkg@package-spec.test', 'x',
    now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, 'pkg', 'user', 'student', 'pkg@package-spec.test', 'Asia/Seoul')
  on conflict (id) do update set member_type = 'student';
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, paid_at, created_at,
    student_profile_id, approval_status, approval_method, requested_at, responded_at
  ) values (
    'pkg-order-1', v_id, 'paid', 'pkg-order-1', 9900, 0, 9900, 'pkg@package-spec.test', now(), now(),
    v_id, 'approved', 'self', now(), now()
  );
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  select 'pkg-order-1', p.slug, p.service_key, p.name, p.list_price, p.price, 1, p.id
    from public.products p where p.id = '00000000-0000-4000-8000-0000000000f1';
end $$;

create temp table sold as
  select price, entitlement_snapshot from public.order_items where order_id = 'pkg-order-1';

select pg_temp.expect_text('PRD-04#1.5 패키지를 고친다',
  public.fn_admin_save_package_product(
    '00000000-0000-4000-8000-0000000000f1', pg_temp.pkg_values('고친 패키지', 20000, 15000),
    jsonb_build_array(pg_temp.component('pkg-c', '00000000-0000-4000-8000-0000000000c1', 3, 4, null, 7000)),
    false)::text, 'true');
select pg_temp.expect_text('고친 값과 구성이 상품에 남는다',
  (select name || ' ' || price || ' ' || pg_temp.parts(id) from public.products
    where id = '00000000-0000-4000-8000-0000000000f1'), '고친 패키지 15000 1:c1:3/4/-:7000');
select pg_temp.expect_text('PRD-04#1.5 이미 산 사람의 가격과 구성은 그대로다',
  (select (i.price = s.price and i.entitlement_snapshot = s.entitlement_snapshot
           and jsonb_array_length(i.entitlement_snapshot -> 'components') = 2)::text
     from public.order_items i, sold s where i.order_id = 'pkg-order-1'), 'true');

select pg_temp.expect_text('단일 상품은 패키지로 고치지 않는다',
  public.fn_admin_save_package_product(
    '00000000-0000-4000-8000-0000000000a1', pg_temp.pkg_values('x', 1000, 1000),
    jsonb_build_array(pg_temp.component('pkg-c', '00000000-0000-4000-8000-0000000000c1', 1, null, null, 1)),
    false)::text, 'false');
select pg_temp.expect_text('단일 상품 이름은 그대로다',
  (select name from public.products where id = '00000000-0000-4000-8000-0000000000a1'), 'pkg single a');

select pg_temp.expect_text('anon, authenticated 는 실행하지 못한다',
  (select bool_or(has_function_privilege(r, 'public.fn_admin_save_package_product(uuid, jsonb, jsonb, boolean)', 'execute'))::text
     from unnest(array['anon', 'authenticated']) r), 'false');

rollback;
