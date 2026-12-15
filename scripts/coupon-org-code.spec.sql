-- =====================================================================
-- 기관 공용 코드 쿠폰(CPN-05 5): 기관마다 공용 코드 하나와 기관별 한도
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-org-code.spec.sql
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

create function pg_temp.expect_check(t text, p_sql text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when check_violation then
    raise notice '[PASS] %', t;
    return;
  end;
  raise exception '[FAIL] %: 저장됐다', t;
end $$;

create function pg_temp.expect_check_unique(t text, p_sql text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when unique_violation then
    raise notice '[PASS] %', t;
    return;
  end;
  raise exception '[FAIL] %: 저장됐다', t;
end $$;

create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.mk_user(p_email text, p_member_type text, p_tenant uuid) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
  values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email, '',
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, 'user', p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set member_type = excluded.member_type, time_zone = excluded.time_zone;
  update public.profiles set tenant_id = p_tenant where id = v_id;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid) on commit drop;
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values ('KAAAAAAA', 'oc-a', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values ('KBBBBBBB', 'oc-b', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values ('KCCCCCCC', 'oc-c', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into fx select 'ta', id from public.tenants where code = 'KAAAAAAA';
insert into fx select 'tb', id from public.tenants where code = 'KBBBBBBB';
insert into fx select 'tc', id from public.tenants where code = 'KCCCCCCC';

create function pg_temp.fx(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

-- 기관 A 고객 둘, 기관 B 고객 둘(학생과 학부모 쌍).
create function pg_temp.mk_pair(p_key text, p_tenant uuid) returns void
language plpgsql as $$
begin
  insert into fx values
    (p_key || '_s', pg_temp.mk_user(p_key || '-s@t.local', 'student', p_tenant)),
    (p_key || '_p', pg_temp.mk_user(p_key || '-p@t.local', 'parent', p_tenant));
  insert into public.parent_child_links (parent_id, student_id, status, responded_at)
  values (pg_temp.fx(p_key || '_p'), pg_temp.fx(p_key || '_s'), 'approved', now());
end $$;
select pg_temp.mk_pair('a1', pg_temp.fx('ta'));
select pg_temp.mk_pair('a2', pg_temp.fx('ta'));
select pg_temp.mk_pair('b1', pg_temp.fx('tb'));
select pg_temp.mk_pair('b2', pg_temp.fx('tb'));
select pg_temp.mk_pair('b3', pg_temp.fx('tb'));

create function pg_temp.mk_order(p_id text, p_key text) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, created_at,
    student_profile_id, parent_profile_id, approval_status, requested_at
  ) values (
    p_id, pg_temp.fx(p_key || '_p'), 'pending', p_id, 10000, 0, 10000, 'org@t.local', now(),
    pg_temp.fx(p_key || '_s'), pg_temp.fx(p_key || '_p'), 'requested', now()
  );
end $$;

create function pg_temp.org_json(p_a text, p_a_limit text, p_b text, p_b_limit text) returns jsonb
language sql as $$
  select jsonb_build_array(
    jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', p_a, 'max_redemptions', p_a_limit::int),
    jsonb_build_object('tenant_id', pg_temp.fx('tb'), 'code', p_b, 'max_redemptions', p_b_limit::int))
$$;

-- 임시저장은 코드를 만들지 않고, 기관별 한도가 틀려도 둔다. 등록하면 기관마다 코드를 만든다.
insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, is_draft, is_active, org_codes)
values ('oc-draft', 1000, 'oc-draft', 'auto', 'org', 3, null, true, false, pg_temp.org_json('ocdraft-a', '0', 'ocdraft-b', '99'));
select pg_temp.expect_text('CPN-05#5.6 임시저장은 틀린 기관별 한도를 둔다 그리고 코드를 만들지 않는다',
  (select count(*)::text from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id where c.slug = 'oc-draft'), '0');

select pg_temp.expect_check('CPN-05#5.6 임시저장을 한도 0 으로 등록하지 못한다',
  $q$update public.coupons set is_draft = false, is_active = true where slug = 'oc-draft'$q$);
update public.coupons set org_codes = pg_temp.org_json('ocdraft-a', '1', 'ocdraft-b', null) where slug = 'oc-draft';
update public.coupons set is_draft = false, is_active = true where slug = 'oc-draft';
select pg_temp.expect_text('CPN-05#5.2 등록하면 기관마다 코드 하나를 대문자로 만든다',
  (select string_agg(format('%s %s %s', cc.code, cc.tenant_id = pg_temp.fx('ta'), coalesce(cc.max_redemptions::text, '-')), ',' order by cc.code)
     from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id where c.slug = 'oc-draft'),
  'OCDRAFT-A t 1,OCDRAFT-B f -');

select pg_temp.expect_check('CPN-05#5.6 기관별 한도가 총 발행 수량보다 크면 등록하지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null,
       jsonb_build_array(jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', 'ocx-a', 'max_redemptions', 4)))$q$);
select pg_temp.expect_check('CPN-05#5.6 기관별 한도 0 은 등록하지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null,
       jsonb_build_array(jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', 'ocx-a', 'max_redemptions', 0)))$q$);
select pg_temp.expect_check('CPN-05#5.6 같은 기관을 두 번 두지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null,
       jsonb_build_array(jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', 'ocx-a'), jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', 'ocx-b')))$q$);
select pg_temp.expect_check('CPN-05#5.6 같은 코드를 두 번 두지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null,
       jsonb_build_array(jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', 'ocx-a'), jsonb_build_object('tenant_id', pg_temp.fx('tb'), 'code', 'OCX-A')))$q$);
select pg_temp.expect_check('CPN-05#5.6 기관 없이 등록하지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null, '[]'::jsonb)$q$);
select pg_temp.expect_check('기관 코드 쿠폰은 기관 칸(tenant_id)과 함께 쓰지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, tenant_id, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null, pg_temp.fx('ta'),
       jsonb_build_array(jsonb_build_object('tenant_id', pg_temp.fx('tb'), 'code', 'ocx-a')))$q$);
select pg_temp.expect_check_unique('CPN-05#5.2 다른 쿠폰이 가진 코드는 쓰지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null,
       jsonb_build_array(jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', 'ocdraft-a')))$q$);
insert into public.coupons (title, discount_amount, slug, grant_type, code, max_redemptions)
values ('oc-plain', 1000, 'oc-plain', 'auto', 'OCPLAINCODE', 10);
select pg_temp.expect_check_unique('CPN-05#5.2 공용 코드 칸에 이미 있는 코드는 쓰지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
     values ('x', 1000, 'oc-x', 'auto', 'org', 3, null,
       jsonb_build_array(jsonb_build_object('tenant_id', pg_temp.fx('ta'), 'code', 'ocplaincode')))$q$);

select pg_temp.expect_check('등록한 기관 코드 쿠폰은 코드 모양을 바꾸지 못한다',
  $q$update public.coupons set code_shape = null where slug = 'oc-draft'$q$);
select pg_temp.expect_check('등록한 기관 코드 쿠폰은 기관 목록을 바꾸지 못한다',
  $q$update public.coupons set org_codes = '[]'::jsonb where slug = 'oc-draft'$q$);
select pg_temp.expect_check('등록한 기관 코드 쿠폰은 총 발행 수량을 바꾸지 못한다',
  $q$update public.coupons set max_redemptions = 9 where slug = 'oc-draft'$q$);
select pg_temp.expect_check('등록한 기관 코드 쿠폰은 임시저장으로 되돌리지 못한다',
  $q$update public.coupons set is_draft = true, is_active = false where slug = 'oc-draft'$q$);

-- 결제. 총 3장, 기관 A 는 한도 1, 기관 B 는 한도 비움.
insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, org_codes)
values ('oc-live', 1000, 'oc-live', 'auto', 'org', 3, null, pg_temp.org_json('oclive-a', '1', 'oclive-b', null));
create temp table oc (k text primary key, id uuid) on commit drop;
insert into oc select case cc.tenant_id when pg_temp.fx('ta') then 'a' else 'b' end, cc.id
  from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id where c.slug = 'oc-live';

select pg_temp.mk_order('oc-a1', 'a1');
select pg_temp.mk_order('oc-a1x', 'a1');
select pg_temp.mk_order('oc-a1y', 'a1');
select pg_temp.mk_order('oc-a2', 'a2');
select pg_temp.mk_order('oc-b1', 'b1');
select pg_temp.mk_order('oc-b2', 'b2');
select pg_temp.mk_order('oc-b3', 'b3');

create function pg_temp.by_code(p_code text, p_key text, p_order text) returns text
language sql as $$
  select coalesce((
    select format('%s %s %s', u.eligible, u.discount_amount, coalesce(u.reason, '-'))
      from public.fn_coupon_by_code(' ' || p_code || ' ', 10000, pg_temp.fx(p_key || '_s'), p_order) u), 'none')
$$;
create function pg_temp.approve(p_order text, p_key text, p_id uuid) returns text
language plpgsql as $$
begin
  perform pg_temp.as_user(pg_temp.fx(p_key || '_p'));
  return (select format('%s %s %s', r.discount_amount, r.amount, cardinality(r.skipped_coupon_ids))
    from public.fn_respond_enrollment(p_order, true, null, array[p_id]) r);
end $$;

select pg_temp.as_user(pg_temp.fx('a1_p'));
select pg_temp.expect_text('CPN-05#5.2 소속 기관의 코드는 소문자로 넣어도 쓸 수 있다', pg_temp.by_code('oclive-a', 'a1', 'oc-a1'), 't 1000 -');
select pg_temp.expect_text('CPN-05#5.3 다른 기관 고객은 코드를 쓸 수 없다', pg_temp.by_code('oclive-b', 'a1', 'oc-a1'), 'f 1000 org_mismatch');
select pg_temp.expect_text('CPN-05#5.3 기관 코드 쿠폰은 쿠폰 id 로는 적용하지 못한다',
  pg_temp.approve('oc-a1x', 'a1', (select id from public.coupons where slug = 'oc-live')), '0 10000 1');
select pg_temp.expect_text('CPN-05#5.3 다른 기관의 코드는 승인에도 적용하지 않는다',
  pg_temp.approve('oc-a1y', 'a1', (select id from oc where k = 'b')), '0 10000 1');
select pg_temp.expect_text('CPN-05#5.3 소속 기관의 코드는 승인에 적용한다',
  pg_temp.approve('oc-a1', 'a1', (select id from oc where k = 'a')), '1000 9000 0');
select pg_temp.expect_text('CPN-05#5.3 사용 이력은 기관 코드를 org_code_id 에 남기고 code_id 는 비운다',
  (select format('%s %s', cr.org_code_id = (select id from oc where k = 'a'), cr.code_id is null)
     from public.coupon_redemptions cr where cr.order_id = 'oc-a1'), 't t');

select pg_temp.as_user(pg_temp.fx('a2_p'));
select pg_temp.expect_text('CPN-05#5.7 기관별 한도에 닿으면 그 기관의 코드는 더 쓸 수 없다고 알린다',
  pg_temp.by_code('oclive-a', 'a2', 'oc-a2'), 'f 1000 sold_out');
select pg_temp.expect_text('CPN-05#5.7 한도에 닿은 기관의 코드는 승인에도 적용하지 않는다',
  pg_temp.approve('oc-a2', 'a2', (select id from oc where k = 'a')), '0 10000 1');

select pg_temp.as_user(pg_temp.fx('b1_p'));
select pg_temp.expect_text('CPN-05#5.7 다른 기관의 코드는 계속 쓸 수 있다', pg_temp.by_code('oclive-b', 'b1', 'oc-b1'), 't 1000 -');
select pg_temp.expect_text('CPN-05#5.7 다른 기관 코드를 승인에 적용한다',
  pg_temp.approve('oc-b1', 'b1', (select id from oc where k = 'b')), '1000 9000 0');
select pg_temp.expect_text('CPN-05#5.4 기관별 한도를 비우면 같은 기관의 다른 고객도 쓴다',
  pg_temp.approve('oc-b2', 'b2', (select id from oc where k = 'b')), '1000 9000 0');

select pg_temp.as_user(pg_temp.fx('b3_p'));
select pg_temp.expect_text('CPN-05#5.5 총 발행 수량에 닿으면 한도가 비어 있는 기관도 쓸 수 없다',
  pg_temp.by_code('oclive-b', 'b3', 'oc-b3'), 'f 1000 sold_out');
select pg_temp.expect_text('CPN-05#5.5 총 발행 수량에 닿으면 승인에도 적용하지 않는다',
  pg_temp.approve('oc-b3', 'b3', (select id from oc where k = 'b')), '0 10000 1');

rollback;
