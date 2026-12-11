-- =====================================================================
-- 쿠폰의 적용 범위와 적용 제외 상품(CPN-02#7, #8, CPN-03#6, PRD-04#10)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-scope.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다.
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

create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.mk_user(p_email text, p_member_type text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, 'user', p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set member_type = excluded.member_type, time_zone = excluded.time_zone;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid) on commit drop;
insert into fx values
  ('student', pg_temp.mk_user('scope-student@t.local', 'student')),
  ('parent', pg_temp.mk_user('scope-parent@t.local', 'parent'));
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
select (select v from fx where k = 'parent'), (select v from fx where k = 'student'), 'approved', now();

insert into public.programs (program_key, name)
select k, k from unnest(array['cs-prog-a', 'cs-prog-b', 'cs-prog-c', 'cs-prog-d']) k
on conflict (program_key) do nothing;

-- 단품 A(카테고리 cs-a, 10000원), 단품 B(cs-b, 25000원), 패키지 P(cs-a, 30000원).
insert into public.products
  (id, service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('00000000-0000-4000-8000-00000000c5a1', 'cs-a', 'spec', 'scope a', 'scope-a', 'cs-prog-a', 10000, 10000, 1, null, null),
  ('00000000-0000-4000-8000-00000000c5b1', 'cs-b', 'spec', 'scope b', 'scope-b', 'cs-prog-b', 25000, 25000, 1, null, null),
  ('00000000-0000-4000-8000-00000000c5f1', 'cs-a', 'spec', 'scope pack', 'scope-pack', 'cs-prog-c', 30000, 30000, 1, null, null);
insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
values
  ('00000000-0000-4000-8000-00000000c5f1', 'cs-prog-c', 1, null, null, 20000),
  ('00000000-0000-4000-8000-00000000c5f1', 'cs-prog-d', 1, null, null, 20000);

create function pg_temp.mk_order(p_id text) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, created_at,
    student_profile_id, parent_profile_id, approval_status, requested_at
  ) values (
    p_id, (select v from fx where k = 'parent'), 'pending', p_id, 65000, 0, 65000, 'scope@t.local', now(),
    (select v from fx where k = 'student'), (select v from fx where k = 'parent'), 'requested', now()
  );
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  select p_id, p.slug, p.service_key, p.name, p.list_price, p.price, 1, p.id
    from unnest(array['scope-a', 'scope-b', 'scope-pack']) with ordinality as s(slug, n)
    join public.products p on p.slug = s.slug
   order by s.n;
end $$;

select pg_temp.mk_order('scope-order');

-- 넣지 않은 칸의 기본값은 모든 상품, 적용 제외 지정 안 함이다.
insert into public.coupons (title, discount_amount, slug, grant_type) values ('sc-all', 1000, 'sc-all', 'auto');
select pg_temp.expect_text('CPN-02#7.1 CPN-02#8.1 새 쿠폰의 기본값',
  (select format('%s %s %s %s', scope_type, scope_category_keys, scope_product_ids, excluded_product_ids)
     from public.coupons where slug = 'sc-all'), 'all {} {} {}');

do $$
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, scope_type)
  values ('sc-empty', 1000, 'sc-empty', 'auto', 'category');
  raise exception '[FAIL] 고른 카테고리가 없는 특정 카테고리 쿠폰이 저장됐다';
exception when check_violation then
  raise notice '[PASS] 특정 카테고리는 카테고리가 있어야 한다';
end $$;
do $$
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, scope_type)
  values ('sc-empty', 1000, 'sc-empty', 'auto', 'product');
  raise exception '[FAIL] 고른 상품이 없는 특정 상품 쿠폰이 저장됐다';
exception when check_violation then
  raise notice '[PASS] 특정 상품은 상품이 있어야 한다';
end $$;

insert into public.coupons
  (title, discount_type, discount_amount, discount_rate, min_amount, slug, code, grant_type,
   scope_type, scope_category_keys, scope_product_ids, excluded_product_ids)
values
  ('sc-cat', 'rate', null, 50, 0, 'sc-cat', null, 'auto', 'category', '{cs-a}', '{}', '{}'),
  ('sc-prod', 'amount', 3000, null, 0, 'sc-prod', 'scprod', 'auto', 'product', '{}',
     '{00000000-0000-4000-8000-00000000c5b1}', '{}'),
  ('sc-excl', 'rate', null, 10, 0, 'sc-excl', null, 'auto', 'all', '{}', '{}',
     '{00000000-0000-4000-8000-00000000c5a1,00000000-0000-4000-8000-00000000c5b1}'),
  ('sc-none', 'amount', 1000, null, 0, 'sc-none', 'scnone', 'auto', 'category', '{cs-z}', '{}', '{}'),
  ('sc-big', 'amount', 10000, null, 0, 'sc-big', null, 'auto', 'category', '{cs-a}', '{}', '{}'),
  ('sc-pack', 'amount', 2000, null, 0, 'sc-pack', null, 'auto', 'product', '{}',
     '{00000000-0000-4000-8000-00000000c5f1}', '{}'),
  ('sc-min', 'amount', 500, null, 20000, 'sc-min', null, 'auto', 'category', '{cs-a}', '{}', '{}'),
  ('sc-nopack', 'rate', null, 10, 0, 'sc-nopack', null, 'auto', 'all', '{}', '{}',
     '{00000000-0000-4000-8000-00000000c5f1}');

-- 결제 화면 목록: 할인액은 쓸 수 있는 상품 금액에만 건다.
create function pg_temp.usable(p_slug text, p_order text) returns text
language sql as $$
  select format('%s %s %s', u.eligible, u.discount_amount, coalesce(u.reason, '-'))
    from public.fn_usable_coupons(65000, (select v from fx where k = 'student'), p_order) u
    join public.coupons c on c.id = u.id
   where c.slug = p_slug
$$;

select pg_temp.as_user((select v from fx where k = 'parent'));

select pg_temp.expect_text('CPN-02#7.1 모든 상품', pg_temp.usable('sc-all', 'scope-order'), 't 1000 -');
-- 패키지는 카테고리가 같아도 특정 카테고리에 들지 않는다(A 10000원의 50%).
select pg_temp.expect_text('CPN-02#7.4 특정 카테고리', pg_temp.usable('sc-cat', 'scope-order'), 't 5000 -');
select pg_temp.expect_text('CPN-02#7.1 특정 상품', pg_temp.usable('sc-prod', 'scope-order'), 't 3000 -');
select pg_temp.expect_text('CPN-02#8.1 적용 제외 상품', pg_temp.usable('sc-excl', 'scope-order'), 't 3000 -');
select pg_temp.expect_text('PRD-04#10.12 패키지를 특정 상품으로 고른 쿠폰', pg_temp.usable('sc-pack', 'scope-order'), 't 2000 -');
-- 소속 없는 패키지는 적용 제외 상품으로 뺀다(A 10000원과 B 25000원의 10%).
select pg_temp.expect_text('PRD-04#10.12 적용 제외로 뺀 패키지', pg_temp.usable('sc-nopack', 'scope-order'), 't 3500 -');
select pg_temp.expect_text('쓸 상품이 없는 쿠폰', pg_temp.usable('sc-none', 'scope-order'), 'f 1000 not_applicable');
select pg_temp.expect_text('할인이 쓸 수 있는 금액에 닿는 쿠폰', pg_temp.usable('sc-big', 'scope-order'), 'f 10000 exceeds_applicable');
select pg_temp.expect_text('최소 주문 금액은 주문 전체 판매가와 비교한다', pg_temp.usable('sc-min', 'scope-order'), 't 500 -');
select pg_temp.expect_text('주문 없이는 범위 쿠폰을 쓸 수 없다', pg_temp.usable('sc-prod', null), 'f 3000 not_applicable');

select pg_temp.expect_text('CPN-02#7.1 코드 입력 조회도 같다',
  (select format('%s %s %s', u.eligible, u.discount_amount, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code('scprod', 65000, (select v from fx where k = 'student'), 'scope-order') u), 't 3000 -');
select pg_temp.expect_text('코드 입력 조회의 쓸 상품 없음',
  (select format('%s %s %s', u.eligible, u.discount_amount, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code('scnone', 65000, (select v from fx where k = 'student'), 'scope-order') u),
  'f 1000 not_applicable');

-- 승인: 쓸 수 없는 쿠폰은 건너뛰고, 범위 쿠폰은 쓸 수 있는 금액으로 청구한다.
select pg_temp.mk_order('scope-order-skip');
select pg_temp.expect_text('쓸 수 없는 쿠폰은 승인 때 적용하지 않는다',
  (select format('%s %s', r.discount_amount, cardinality(r.skipped_coupon_ids))
     from public.fn_respond_enrollment('scope-order-skip', true, null,
       array(select id from public.coupons where slug in ('sc-none', 'sc-big'))) r), '0 2');
select pg_temp.expect_text('CPN-02#7.4 승인 할인은 쓸 수 있는 금액의 50%',
  (select format('%s %s', r.discount_amount, r.amount)
     from public.fn_respond_enrollment('scope-order', true, null,
       array(select id from public.coupons where slug = 'sc-cat')) r), '5000 60000');
select pg_temp.expect_text('사용 이력에 적용한 주문 줄을 남긴다',
  (select string_agg(oi.product_slug, ',' order by oi.id)
     from public.coupon_redemptions cr
     join public.order_items oi on oi.id = any (cr.order_item_ids)
    where cr.order_id = 'scope-order'), 'scope-a');

-- 할인액은 쿠폰이 걸린 줄에만 나눈다(약관 제33조의3, CPN-02#7.2).
create function pg_temp.split(p_order text) returns text
language sql as $$
  select string_agg(format('%s:%s', s.program_key, s.paid_amount), ',' order by s.program_key)
    from public.fn_order_paid_split(p_order) s
$$;
create function pg_temp.revenue(p_order text) returns text
language sql as $$
  select string_agg(format('%s:%s', i.item_name, i.discount_amount), ',' order by i.order_item_id)
    from public.admin_revenue_items i
   where i.order_id = p_order
$$;

update public.orders set status = 'paid', paid_at = now() where id = 'scope-order';

select pg_temp.expect_text('CPN-02#7.2 줄 결제액',
  pg_temp.split('scope-order'), 'cs-prog-a:5000,cs-prog-b:25000,cs-prog-c:15000,cs-prog-d:15000');
select pg_temp.expect_text('CPN-02#7.2 매출 줄 할인금액',
  pg_temp.revenue('scope-order'), 'scope a:5000,scope b:0,scope pack:0');

-- 뒤에 상품 카테고리를 옮기거나 사용 이력을 무효로 해도 판 때의 배분은 그대로다.
update public.products set service_key = 'cs-b' where slug = 'scope-a';
update public.coupon_redemptions set voided_at = now(), void_reason = 'spec' where order_id = 'scope-order';
select pg_temp.expect_text('판 때의 배분을 유지한다',
  pg_temp.split('scope-order'), 'cs-prog-a:5000,cs-prog-b:25000,cs-prog-c:15000,cs-prog-d:15000');

rollback;
