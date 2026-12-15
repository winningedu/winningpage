-- =====================================================================
-- 쿠폰 사용 가능 판정: 최소 주문 금액(CPN-04#3.3), 소속(CPN-02-1#1.7), 소속 지정 상품 주문(CPN-02#8.2)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-eligibility.spec.sql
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

create function pg_temp.mk_user(p_email text, p_member_type text, p_tenant uuid default null) returns uuid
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
  insert into public.profiles (id, name, role, member_type, email, time_zone, tenant_id)
  values (v_id, p_email, 'user', p_member_type, p_email, 'Asia/Seoul', p_tenant)
  on conflict (id) do update
    set member_type = excluded.member_type, time_zone = excluded.time_zone, tenant_id = excluded.tenant_id;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid) on commit drop;

-- 학생 하나와 연결된 학부모 하나. 결제 화면 함수는 학부모가 부른다.
create function pg_temp.mk_pair(p_key text, p_tenant uuid default null) returns void
language plpgsql as $$
declare
  v_student uuid := pg_temp.mk_user(p_key || '-student@t.local', 'student', p_tenant);
  v_parent uuid := pg_temp.mk_user(p_key || '-parent@t.local', 'parent', null);
begin
  insert into fx values (p_key || '_s', v_student), (p_key || '_p', v_parent);
  insert into public.parent_child_links (parent_id, student_id, status, responded_at)
  values (v_parent, v_student, 'approved', now());
end $$;

create function pg_temp.mk_order(p_id text, p_key text) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, created_at,
    student_profile_id, parent_profile_id, approval_status, requested_at
  ) values (
    p_id, (select v from fx where k = p_key || '_p'), 'pending', p_id, 10000, 0, 10000, 'spec@t.local', now(),
    (select v from fx where k = p_key || '_s'), (select v from fx where k = p_key || '_p'), 'requested', now()
  );
end $$;

-- 그 쌍의 학부모가 결제 화면 목록에서 보는 쿠폰 하나의 "가능 여부 사유".
create function pg_temp.usable(p_slug text, p_key text, p_subtotal int, p_order text default null) returns text
language plpgsql as $$
declare
  v_out text;
begin
  perform pg_temp.as_user((select v from fx where k = p_key || '_p'));
  select format('%s %s', u.eligible, coalesce(u.reason, '-')) into v_out
    from public.fn_usable_coupons(p_subtotal, (select v from fx where k = p_key || '_s'), p_order) u
    join public.coupons c on c.id = u.id
   where c.slug = p_slug;
  return coalesce(v_out, 'none');
end $$;

insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
values ('KMAAAAAA', 'celg-a', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')), ('KMBBBBBB', 'celg-b', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into fx select 't_' || right(name, 1), id from public.tenants where name like 'celg-%';

select pg_temp.mk_pair('in', (select v from fx where k = 't_a'));
select pg_temp.mk_pair('other', (select v from fx where k = 't_b'));
select pg_temp.mk_pair('none');

-- 최소 주문 금액: 주문 금액이 이 값보다 적으면 쓸 수 없다(CPN-04#3.3).
insert into public.coupons (title, discount_amount, slug, grant_type, min_amount)
values ('el-min', 3000, 'el-min', 'auto', 40000);
select pg_temp.expect_text('CPN-04#3.3 주문 금액이 최소 주문 금액보다 적으면 below_min_amount', pg_temp.usable('el-min', 'none', 39999), 'f below_min_amount');
select pg_temp.expect_text('CPN-04#3.3 주문 금액이 최소 주문 금액과 같으면 쓸 수 있다', pg_temp.usable('el-min', 'none', 40000), 't -');
select pg_temp.expect_text('CPN-04#3.3 주문 금액이 최소 주문 금액보다 많으면 쓸 수 있다', pg_temp.usable('el-min', 'none', 100000), 't -');
insert into public.coupons (title, discount_amount, slug, grant_type, code, min_amount)
values ('el-min-code', 5000, 'el-min-code', 'auto', 'ELMINCODE', 100000);
select pg_temp.as_user((select v from fx where k = 'none_p'));
select pg_temp.expect_text('CPN-04#3.3 코드로 찾은 쿠폰도 최소 주문 금액에 못 미치면 below_min_amount',
  (select format('%s %s', u.eligible, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code('elmincode', 99999, (select v from fx where k = 'none_s'), null) u), 'f below_min_amount');

-- 소속 쿠폰: 그 소속이 아닌 고객은 쓸 수 없다(CPN-02-1#1.7).
insert into public.coupons (title, discount_amount, slug, grant_type, tenant_id)
values ('el-tenant', 1000, 'el-tenant', 'auto', (select v from fx where k = 't_a'));
select pg_temp.expect_text('CPN-02-1#1.7 쿠폰의 소속에 속한 고객은 쓸 수 있다', pg_temp.usable('el-tenant', 'in', 10000), 't -');
select pg_temp.expect_text('CPN-02-1#1.7 다른 소속의 고객은 org_mismatch 로 쓸 수 없다', pg_temp.usable('el-tenant', 'other', 10000), 'f org_mismatch');
select pg_temp.expect_text('CPN-02-1#1.7 소속이 없는 고객은 org_mismatch 로 쓸 수 없다', pg_temp.usable('el-tenant', 'none', 10000), 'f org_mismatch');
select pg_temp.expect_text('CPN-02-1#1.7 소속 쿠폰이 아닌 쿠폰은 소속과 관계없이 쓸 수 있다', pg_temp.usable('el-min', 'other', 40000), 't -');

-- 소속을 지정한 상품이 든 주문은 쿠폰을 모두 쓰지 못한다(CPN-02#8.2).
insert into public.programs (program_key, name)
select k, k from unnest(array['el-prog-a', 'el-prog-b']) k
on conflict (program_key) do nothing;
insert into public.products
  (id, service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days, tenant_id)
values
  ('00000000-0000-4000-8000-0000000e1a01', 'el-a', 'spec', 'el org product', 'el-org', 'el-prog-a', 10000, 10000, 1, null, null,
     (select v from fx where k = 't_a')),
  ('00000000-0000-4000-8000-0000000e1b01', 'el-b', 'spec', 'el plain product', 'el-plain', 'el-prog-b', 10000, 10000, 1, null, null, null);

create function pg_temp.mk_item_order(p_id text, p_key text, p_slug text) returns void
language plpgsql as $$
begin
  perform pg_temp.mk_order(p_id, p_key);
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  select p_id, p.slug, p.service_key, p.name, p.list_price, p.price, 1, p.id from public.products p where p.slug = p_slug;
end $$;
select pg_temp.mk_item_order('el-org-order', 'in', 'el-org');
select pg_temp.mk_item_order('el-plain-order', 'in', 'el-plain');

insert into public.coupons (title, discount_amount, slug, grant_type)
values ('el-auto', 1000, 'el-auto', 'auto');
insert into public.coupons (title, discount_amount, slug, grant_type, code)
values ('el-auto-code', 1000, 'el-auto-code', 'auto', 'ELAUTOCODE');

select pg_temp.expect_text('CPN-02#8.2 소속 지정 상품이 든 주문에는 일반 쿠폰을 쓸 수 없다', pg_temp.usable('el-auto', 'in', 10000, 'el-org-order'), 'f org_product_excluded');
select pg_temp.expect_text('CPN-02#8.2 소속 지정 상품이 든 주문에는 그 소속의 쿠폰도 쓸 수 없다', pg_temp.usable('el-tenant', 'in', 10000, 'el-org-order'), 'f org_product_excluded');
select pg_temp.expect_text('CPN-02#8.2 소속 지정 상품이 든 주문에는 최소 금액을 채운 쿠폰도 쓸 수 없다', pg_temp.usable('el-min', 'in', 50000, 'el-org-order'), 'f org_product_excluded');
select pg_temp.as_user((select v from fx where k = 'in_p'));
select pg_temp.expect_text('CPN-02#8.2 코드로 찾은 쿠폰도 소속 지정 상품이 든 주문에는 쓸 수 없다',
  (select format('%s %s', u.eligible, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code('elautocode', 10000, (select v from fx where k = 'in_s'), 'el-org-order') u), 'f org_product_excluded');
select pg_temp.expect_text('CPN-02#8.2 소속 지정 상품이 없는 주문에는 쿠폰을 쓸 수 있다', pg_temp.usable('el-auto', 'in', 10000, 'el-plain-order'), 't -');

rollback;
