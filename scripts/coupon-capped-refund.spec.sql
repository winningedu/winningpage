-- =====================================================================
-- 최대 할인 금액으로 줄어든 비율 할인 쿠폰도 정률 할인 쿠폰으로 환불 몫을 나눈다(CPN-02#4.5, 약관 제33조의3)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-capped-refund.spec.sql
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
  ('student', pg_temp.mk_user('capref-student@t.local', 'student')),
  ('parent', pg_temp.mk_user('capref-parent@t.local', 'parent'));
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
select (select v from fx where k = 'parent'), (select v from fx where k = 'student'), 'approved', now();

insert into public.programs (program_key, name)
select k, k from unnest(array['cr-a', 'cr-b']) k on conflict (program_key) do nothing;

-- 패키지 하나(판매가 40000원). 구성 개별 정가는 10000원과 30000원이다.
insert into public.products
  (id, service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('00000000-0000-4000-8000-00000000e0f1', 'cr-pack', 'spec', 'capref pack', 'capref-pack', 'cr-a', 40000, 40000, 1, null, null);
insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
values
  ('00000000-0000-4000-8000-00000000e0f1', 'cr-a', 1, null, null, 10000),
  ('00000000-0000-4000-8000-00000000e0f1', 'cr-b', 1, null, null, 30000);

create function pg_temp.mk_order(p_id text) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, created_at,
    student_profile_id, parent_profile_id, approval_status, requested_at
  ) values (
    p_id, (select v from fx where k = 'parent'), 'pending', p_id, 40000, 0, 40000, 'capref@t.local', now(),
    (select v from fx where k = 'student'), (select v from fx where k = 'parent'), 'requested', now()
  );
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  select p_id, p.slug, p.service_key, p.name, p.list_price, p.price, 1, p.id
    from public.products p where p.slug = 'capref-pack';
end $$;

-- 50% 비율 할인(20000원)이 최대 할인 금액 4000원으로 줄어든다.
insert into public.coupons
  (title, discount_type, discount_amount, discount_rate, max_discount_amount, min_amount, slug, grant_type)
values ('cr-cap', 'rate', null, 50, 4000, 0, 'cr-cap', 'auto');

select pg_temp.as_user((select v from fx where k = 'parent'));
select pg_temp.mk_order('cr-order');
select pg_temp.expect_text('CPN-02#4.5 최대 할인 금액으로 줄어든 할인액',
  (select r.discount_amount::text
     from public.fn_respond_enrollment('cr-order', true, null,
       array(select id from public.coupons where slug = 'cr-cap')) r), '4000');

update public.orders set status = 'paid', paid_at = now() where id = 'cr-order';

-- 실제 할인액 4000원을 구성 개별 정가 합계 40000원으로 나눈 10%를 구성마다 곱한다.
-- 구성 몫: 10000원 구성은 1000원, 30000원 구성은 3000원을 할인으로 진다.
create function pg_temp.split(p_order text) returns text
language sql as $$
  select string_agg(format('%s:%s', s.program_key, s.paid_amount), ',' order by s.program_key)
    from public.fn_order_paid_split(p_order) s
$$;
select pg_temp.expect_text('CPN-02#4.5 줄이 줄어든 비율 할인 쿠폰도 개별 정가 비례로 나눈다',
  pg_temp.split('cr-order'), 'cr-a:9000,cr-b:27000');

rollback;
