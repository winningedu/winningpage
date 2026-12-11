-- =====================================================================
-- 지정 발행 쿠폰은 공개 읽기(coupons public read)에 드러나지 않는다 (CPN-02#3)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   docker exec -i supabase_db_winningpage psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < scripts/coupon-target-public-read.spec.sql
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
    set role = excluded.role, member_type = excluded.member_type,
        name = excluded.name, time_zone = excluded.time_zone;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid) on commit drop;
grant select on fx to anon, authenticated;

insert into fx
select 'redeemer', pg_temp.mk_user('cpub-redeemer@t.local', 'student')
union all select 'other', pg_temp.mk_user('cpub-other@t.local', 'student')
union all select 'parent', pg_temp.mk_user('cpub-parent@t.local', 'parent');

insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, target_type)
values ('cpub-plain', 1000, 'cpub-plain', 'auto', null, null);
insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, target_type)
values ('cpub-targeted', 1000, 'cpub-targeted', 'granted', 1, 'all');

-- 대상 쿠폰을 쓴 고객의 주문 내역(마이페이지)은 쿠폰 이름을 읽어야 한다.
insert into public.orders (id, user_id, amount, list_amount, discount_amount, customer_email, student_profile_id, parent_profile_id)
select 'cpub-order', (select v from fx where k = 'parent'), 9000, 10000, 1000, 'cpub-redeemer@t.local', v, (select v from fx where k = 'parent')
  from fx where k = 'redeemer';
insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount)
select c.id, (select v from fx where k = 'redeemer'), 'cpub-order', 1000
  from public.coupons c where c.slug = 'cpub-targeted';

create function pg_temp.as_role(p_role text, p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', p_role)::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
end $$;

-- 역할을 바꾸면 pg_temp 함수를 못 부르므로, 그 역할로 본 건수를 표에 적고 postgres 로 돌아와 단언한다.
create temp table seen (k text primary key, n int);
grant insert on seen to anon, authenticated;

create function pg_temp.n(p_k text) returns text
language sql as $$ select n::text from seen where k = p_k $$;

-- anon
set local role anon;
insert into seen select 'anon plain', count(*) from public.coupons where slug = 'cpub-plain';
insert into seen select 'anon targeted', count(*) from public.coupons where slug = 'cpub-targeted';
reset role;
select pg_temp.expect_text('anon: 대상 없는 활성 쿠폰은 보인다', pg_temp.n('anon plain'), '1');
select pg_temp.expect_text('anon: 대상 쿠폰은 안 보인다', pg_temp.n('anon targeted'), '0');

-- authenticated 이지만 쓴 적 없는 고객
select pg_temp.as_role('authenticated', (select v from fx where k = 'other'));
set local role authenticated;
insert into seen select 'other plain', count(*) from public.coupons where slug = 'cpub-plain';
insert into seen select 'other targeted', count(*) from public.coupons where slug = 'cpub-targeted';
reset role;
select pg_temp.expect_text('authenticated: 대상 없는 활성 쿠폰은 보인다', pg_temp.n('other plain'), '1');
select pg_temp.expect_text('authenticated: 남의 대상 쿠폰은 안 보인다', pg_temp.n('other targeted'), '0');

-- 그 쿠폰을 쓴 고객은 자기 주문 내역(마이페이지의 coupon_redemptions 안 coupons)에서 이름을 읽는다.
select pg_temp.as_role('authenticated', (select v from fx where k = 'redeemer'));
set local role authenticated;
insert into seen
select 'redeemer targeted', count(*)
  from public.coupon_redemptions r join public.coupons c on c.id = r.coupon_id
 where r.order_id = 'cpub-order';
reset role;
select pg_temp.expect_text('쓴 고객: 자기 주문 내역에서 대상 쿠폰 이름이 보인다', pg_temp.n('redeemer targeted'), '1');

-- 꺼진 쿠폰은 여전히 안 보인다(범위를 넓히지 않았다).
update public.coupons set is_active = false where slug = 'cpub-plain';
set local role anon;
insert into seen select 'anon inactive', count(*) from public.coupons where slug = 'cpub-plain';
reset role;
select pg_temp.expect_text('anon: 꺼진 쿠폰은 안 보인다', pg_temp.n('anon inactive'), '0');

rollback;
