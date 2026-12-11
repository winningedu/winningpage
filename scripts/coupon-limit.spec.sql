-- =====================================================================
-- 쿠폰의 총 발행 수량 한도(CPN-01#9.4, 9.7, 9.8)와 쓴 코드(CPN-05#3.3)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-limit.spec.sql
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

select pg_temp.mk_pair('a');
select pg_temp.mk_pair('b');
select pg_temp.mk_pair('c');
select pg_temp.mk_order('lm-o1', 'a');
select pg_temp.mk_order('lm-o2', 'b');
select pg_temp.mk_order('lm-o3', 'c');

create function pg_temp.redeem(p_slug text, p_order text, p_key text) returns void
language sql as $$
  insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount)
  select c.id, (select v from fx where k = p_key || '_p'), p_order, 1000
    from public.coupons c where c.slug = p_slug
$$;

-- 한도는 쓰인 횟수로 센다. 받은 고객 수가 아니다(CPN-01#9.4).
insert into public.coupons (title, discount_amount, slug, grant_type, max_redemptions)
values ('lm-auto', 1000, 'lm-auto', 'auto', 2);

select pg_temp.expect_text('CPN-01#9.7 쓰인 횟수가 한도 아래면 쓸 수 있다', pg_temp.usable('lm-auto', 'c', 10000), 't -');
select pg_temp.redeem('lm-auto', 'lm-o1', 'a');
select pg_temp.expect_text('CPN-01#9.7 한도 하나 모자란 때도 쓸 수 있다', pg_temp.usable('lm-auto', 'c', 10000), 't -');
select pg_temp.redeem('lm-auto', 'lm-o2', 'b');
select pg_temp.expect_text('CPN-01#9.7 쓰인 횟수가 총 발행 수량에 닿으면 sold_out 으로 쓸 수 없다', pg_temp.usable('lm-auto', 'c', 10000), 'f sold_out');

update public.coupon_redemptions set voided_at = now(), void_reason = 'spec'
 where order_id = 'lm-o1';
select pg_temp.expect_text('CPN-01#9.4 무효로 한 사용은 세지 않는다', pg_temp.usable('lm-auto', 'c', 10000), 't -');

-- 받은 고객 수는 한도에 들지 않는다.
insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, max_redemptions)
values ('lm-granted', 1000, 'lm-granted', 'granted', 1, 1);
insert into public.coupon_grants (coupon_id, user_id, granted_by)
select c.id, fx.v, 'signup' from public.coupons c, fx where c.slug = 'lm-granted' and fx.k in ('a_p', 'b_p', 'c_p');
select pg_temp.expect_text('CPN-01#9.4 한도 1 쿠폰을 세 고객이 받아도 아직 소진이 아니다',
  public.fn_coupon_global_redeemed((select id from public.coupons where slug = 'lm-granted'))::text, 'false');
select pg_temp.redeem('lm-granted', 'lm-o3', 'c');
select pg_temp.expect_text('CPN-01#9.7 쓰인 횟수가 한도에 닿으면 받은 고객이 있어도 소진이다',
  public.fn_coupon_global_redeemed((select id from public.coupons where slug = 'lm-granted'))::text, 'true');

-- 다른 사유가 먼저 걸리면 그 사유가 보인다(CPN-01#9.7).
insert into public.coupons (title, discount_amount, slug, grant_type, max_redemptions, min_amount)
values ('lm-min', 1000, 'lm-min', 'auto', 1, 50000);
insert into public.coupons (title, discount_amount, slug, grant_type, max_redemptions, valid_until)
values ('lm-old', 1000, 'lm-old', 'auto', 1, public.fn_local_date(now(), 'Asia/Seoul') - 1);
select pg_temp.mk_order('lm-o4', 'a');
select pg_temp.mk_order('lm-o5', 'a');
select pg_temp.redeem('lm-min', 'lm-o4', 'a');
select pg_temp.redeem('lm-old', 'lm-o5', 'a');
select pg_temp.expect_text('CPN-01#9.7 최소 주문 금액 미달이 소진보다 먼저 보인다', pg_temp.usable('lm-min', 'c', 10000), 'f below_min_amount');
select pg_temp.expect_text('CPN-01#9.7 사용 기한 지남이 소진보다 먼저 보인다', pg_temp.usable('lm-old', 'c', 10000), 'f expired');
select pg_temp.expect_text('CPN-01#9.7 다른 사유가 없으면 소진이다', pg_temp.usable('lm-min', 'c', 60000), 'f sold_out');

-- 코드로 찾아도 같다.
insert into public.coupons (title, discount_amount, slug, grant_type, code, max_redemptions)
values ('lm-code', 1000, 'lm-code', 'auto', 'LMCODE', 1);
select pg_temp.mk_order('lm-o6', 'a');
select pg_temp.redeem('lm-code', 'lm-o6', 'a');
select pg_temp.as_user((select v from fx where k = 'c_p'));
select pg_temp.expect_text('CPN-01#9.7 코드로 찾은 쿠폰도 소진이면 sold_out 이다',
  (select format('%s %s', u.eligible, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code('lmcode', 10000, (select v from fx where k = 'c_s'), null) u), 'f sold_out');

-- 가입 쿠폰은 한도에 닿아도 새 가입 고객에게 계속 들어가고, 받은 고객은 쓸 수 없다(CPN-01#9.8).
insert into public.coupons (title, discount_amount, slug, grant_type, grant_on_signup, max_uses_per_user, max_redemptions, no_expiry)
values ('lm-signup', 1000, 'lm-signup', 'granted', true, 1, 1, true);
select pg_temp.mk_order('lm-o7', 'a');
select pg_temp.redeem('lm-signup', 'lm-o7', 'a');
select pg_temp.expect_text('CPN-01#9.8 가입 쿠폰은 한도에 닿았다',
  public.fn_coupon_global_redeemed((select id from public.coupons where slug = 'lm-signup'))::text, 'true');

select pg_temp.mk_pair('d');
select public.fn_grant_signup_coupons_for_user((select v from fx where k = 'd_s'));
select pg_temp.expect_text('CPN-01#9.8 한도에 닿은 뒤에 가입한 고객에게도 가입 쿠폰이 들어간다',
  (select count(*)::text from public.coupon_grants g join public.coupons c on c.id = g.coupon_id
    where c.slug = 'lm-signup' and g.user_id = (select v from fx where k = 'd_s') and g.revoked_at is null), '1');
select pg_temp.expect_text('CPN-01#9.8 받은 고객은 그 쿠폰을 쓸 수 없다', pg_temp.usable('lm-signup', 'd', 10000), 'f sold_out');

-- 쓴 코드는 다시 만들어지지 않는다(CPN-05#3.3). 쓰는 것과 다시 쓰려는 것 모두 코드 표를 바꾸지 않는다.
insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user)
values ('lm-rand', 1000, 'lm-rand', 'auto', 'random', 3, null);
create temp table lmcodes on commit drop as
  select cc.id, cc.code from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id where c.slug = 'lm-rand';
select pg_temp.mk_order('lm-o8', 'a');
insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount, code_id)
select c.id, (select v from fx where k = 'a_p'), 'lm-o8', 1000, (select id from lmcodes order by code limit 1)
  from public.coupons c where c.slug = 'lm-rand';

create function pg_temp.code_set() returns text
language sql as $$
  select count(*)::text || ' ' || coalesce(md5(string_agg(cc.code, ',' order by cc.code)), '')
    from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id where c.slug = 'lm-rand'
$$;
create temp table before_set as select pg_temp.code_set() as v;
select pg_temp.as_user((select v from fx where k = 'c_p'));
select * from public.fn_coupon_by_code((select code from lmcodes order by code limit 1), 10000, (select v from fx where k = 'c_s'), null);
update public.coupons set title = 'lm-rand 2' where slug = 'lm-rand';
select pg_temp.expect_text('CPN-05#3.3 쓴 코드를 다시 찾고 쿠폰을 고쳐도 코드는 새로 만들어지지 않는다',
  pg_temp.code_set(), (select v from before_set));
select pg_temp.expect_text('CPN-05#3.3 쓴 코드는 그대로 남아 다시 쓸 수 없다고 알린다',
  (select format('%s %s', u.eligible, coalesce(u.reason, '-'))
     from public.fn_coupon_by_code((select code from lmcodes order by code limit 1), 10000, (select v from fx where k = 'c_s'), null) u), 'f already_used');

rollback;
