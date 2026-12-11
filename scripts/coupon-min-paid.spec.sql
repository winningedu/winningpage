-- =====================================================================
-- 쿠폰을 쓴 뒤 결제 금액이 200원보다 적으면 그 쿠폰은 그 주문에 쓰지 못한다(CPN-02#5.7, PRD-02#11)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-min-paid.spec.sql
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
  ('student', pg_temp.mk_user('minpaid-student@t.local', 'student')),
  ('parent', pg_temp.mk_user('minpaid-parent@t.local', 'parent'));
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
select (select v from fx where k = 'parent'), (select v from fx where k = 'student'), 'approved', now();

insert into public.programs (program_key, name) values ('mp-prog', 'mp-prog') on conflict (program_key) do nothing;

-- 판매가 1000원인 단품 하나.
insert into public.products
  (id, service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('00000000-0000-4000-8000-00000000d0a1', 'mp-a', 'spec', 'minpaid a', 'minpaid-a', 'mp-prog', 1000, 1000, 1, null, null);

create function pg_temp.mk_order(p_id text) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, created_at,
    student_profile_id, parent_profile_id, approval_status, requested_at
  ) values (
    p_id, (select v from fx where k = 'parent'), 'pending', p_id, 1000, 0, 1000, 'minpaid@t.local', now(),
    (select v from fx where k = 'student'), (select v from fx where k = 'parent'), 'requested', now()
  );
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  select p_id, p.slug, p.service_key, p.name, p.list_price, p.price, 1, p.id
    from public.products p where p.slug = 'minpaid-a';
end $$;

select pg_temp.mk_order('mp-order');

insert into public.coupons
  (title, discount_type, discount_amount, discount_rate, min_amount, slug, code, grant_type)
values
  ('mp-amt-800', 'amount', 800, null, 0, 'mp-amt-800', 'mpamt800', 'auto'),
  ('mp-amt-801', 'amount', 801, null, 0, 'mp-amt-801', 'mpamt801', 'auto'),
  ('mp-rate-80', 'rate', null, 80, 0, 'mp-rate-80', 'mprate80', 'auto'),
  ('mp-rate-81', 'rate', null, 81, 0, 'mp-rate-81', 'mprate81', 'auto');

create function pg_temp.usable(p_slug text) returns text
language sql as $$
  select format('%s %s %s', u.eligible, u.discount_amount, coalesce(u.reason, '-'))
    from public.fn_usable_coupons(1000, (select v from fx where k = 'student'), 'mp-order') u
    join public.coupons c on c.id = u.id
   where c.slug = p_slug
$$;

select pg_temp.as_user((select v from fx where k = 'parent'));

-- 결제 금액이 정확히 200원이면 쓸 수 있고, 199원이면 쓰지 못한다.
select pg_temp.expect_text('CPN-02#5.7 금액 할인 결제 200원은 쓴다', pg_temp.usable('mp-amt-800'), 't 800 -');
select pg_temp.expect_text('CPN-02#5.7 금액 할인 결제 199원은 못 쓴다', pg_temp.usable('mp-amt-801'), 'f 801 below_min_paid_amount');
select pg_temp.expect_text('CPN-02#5.7 비율 할인 결제 200원은 쓴다', pg_temp.usable('mp-rate-80'), 't 800 -');
select pg_temp.expect_text('CPN-02#5.7 비율 할인 결제 190원은 못 쓴다', pg_temp.usable('mp-rate-81'), 'f 810 below_min_paid_amount');

select pg_temp.expect_text('CPN-02#5.7 코드 입력 조회도 같다',
  (select format('%s %s', u.eligible, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code('mpamt801', 1000, (select v from fx where k = 'student'), 'mp-order') u),
  'f below_min_paid_amount');
select pg_temp.expect_text('CPN-02#5.7 코드 입력 조회 200원은 쓴다',
  (select format('%s %s', u.eligible, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code('mpamt800', 1000, (select v from fx where k = 'student'), 'mp-order') u),
  't -');

-- 승인: 결제 금액이 200원보다 적어지는 쿠폰은 적용하지 않는다.
select pg_temp.expect_text('CPN-02#5.7 승인 때 199원이 되는 쿠폰은 건너뛴다',
  (select format('%s %s %s', r.discount_amount, r.amount, cardinality(r.skipped_coupon_ids))
     from public.fn_respond_enrollment('mp-order', true, null,
       array(select id from public.coupons where slug = 'mp-amt-801')) r), '0 1000 1');

select pg_temp.mk_order('mp-order-ok');
select pg_temp.expect_text('CPN-02#5.7 승인 때 200원이 남는 쿠폰은 적용한다',
  (select format('%s %s %s', r.discount_amount, r.amount, cardinality(r.skipped_coupon_ids))
     from public.fn_respond_enrollment('mp-order-ok', true, null,
       array(select id from public.coupons where slug = 'mp-amt-800')) r), '800 200 0');

rollback;
