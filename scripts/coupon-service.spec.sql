-- =====================================================================
-- 서비스 제공 쿠폰(CPN-02#4, CPN-03#4, CPN-05#2.5, CPN-05#3.2)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-service.spec.sql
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

-- 이용권 만료 계산의 공유 표. apps/api/_lib/service-credit/adjust.ts 의 addMonthsIn 도 같은 줄로 시험한다(tests/serviceCouponMonths.test.ts).
-- ADD_MONTHS_CASES_BEGIN
create temp table add_months_cases (at_ts timestamptz, months int, zone text, want timestamptz) on commit drop;
insert into add_months_cases values
  ('2026-01-31T12:00:00Z', 1, 'Asia/Seoul', '2026-02-27T15:00:00Z'),
  ('2024-01-31T12:00:00Z', 1, 'Asia/Seoul', '2024-02-28T15:00:00Z'),
  ('2026-12-31T20:00:00Z', 2, 'Asia/Seoul', '2027-02-28T15:00:00Z'),
  ('2026-03-15T12:00:00Z', 12, 'America/New_York', '2027-03-15T04:00:00Z');
-- ADD_MONTHS_CASES_END
select pg_temp.expect_text('CPN-02#4.23 이용권 만료 계산(fn_add_months)은 addMonthsIn 과 같다',
  (select count(*)::text from add_months_cases where public.fn_add_months(at_ts, months, zone) is distinct from want), '0');

insert into public.programs (program_key, name)
select k, k from unnest(array['diagnose','target','growth','suhaeng','inquiry','selfeval']) k
on conflict (program_key) do nothing;

create function pg_temp.mk_user(p_name text, p_member_type text, p_tz text default 'Asia/Seoul') returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
  values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_name || '@svc.t.local', '',
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_name, 'user', p_member_type, p_name || '@svc.t.local', p_tz)
  on conflict (id) do update
    set member_type = excluded.member_type, time_zone = excluded.time_zone;
  return v_id;
end $$;

-- profiles.time_zone 은 지금 NOT NULL 이다. 시간대가 없는 학생을 거부하는지 보려고 이 거래 안에서만 푼다(ROLLBACK 된다).
alter table public.profiles alter column time_zone drop not null;
alter table public.profiles drop constraint profiles_time_zone_valid;

create temp table fx (k text primary key, v uuid) on commit drop;
insert into fx values
  ('s1', pg_temp.mk_user('s1', 'student')),
  ('s2', pg_temp.mk_user('s2', 'student', 'America/New_York')),
  ('s3', pg_temp.mk_user('s3', 'student')),
  ('notz', pg_temp.mk_user('notz', 'student', null)),
  ('parent', pg_temp.mk_user('parent', 'parent')),
  ('lonely', pg_temp.mk_user('lonely', 'parent'));
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
select (select v from fx where k = 'parent'), v, 'approved', now() from fx where k in ('s1', 's2');

create function pg_temp.u(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.c(p_slug text) returns uuid language sql as $$ select id from public.coupons where slug = p_slug $$;

-- 저장 규칙
insert into public.coupons (title, slug, grant_type, target_type, benefit_type, service_program_key, service_sessions, service_months, max_uses_per_user)
values ('svc-all', 'svc-all', 'granted', 'all', 'service', 'inquiry', 3, 2, 1);
insert into public.coupons (title, slug, grant_type, target_type, benefit_type, service_program_key, service_months, max_uses_per_user)
values ('svc-goal', 'svc-goal', 'granted', 'all', 'service', 'target', 1, 1);
insert into public.coupons (title, slug, grant_type, code, benefit_type, service_program_key, service_sessions, max_redemptions)
values ('svc-code', 'svc-code', 'auto', 'SVCCODE', 'service', 'growth', 1, 1);
insert into public.coupons (title, slug, grant_type, code_shape, benefit_type, service_program_key, service_sessions, max_redemptions, max_uses_per_user)
values ('svc-random', 'svc-random', 'auto', 'random', 'service', 'suhaeng', 1, 2, null);
select pg_temp.expect_text('CPN-02#4.13 이용기간 제한 없음과 N개월을 저장한다',
  (select string_agg(coalesce(service_months::text, '-'), ',' order by slug) from public.coupons where slug in ('svc-all', 'svc-code')), '2,-');

select pg_temp.expect_check('CPN-02#4.12 목표관리는 횟수를 두지 않는다',
  $q$insert into public.coupons (title, slug, benefit_type, service_program_key, service_sessions, service_months)
     values ('x', 'svc-x', 'service', 'target', 1, 1)$q$);
select pg_temp.expect_check('CPN-02#4.12 목표관리는 이용기간이 필수다',
  $q$insert into public.coupons (title, slug, benefit_type, service_program_key)
     values ('x', 'svc-x', 'service', 'target')$q$);
select pg_temp.expect_check('CPN-02#4.11 목표관리가 아니면 횟수가 있어야 한다',
  $q$insert into public.coupons (title, slug, benefit_type, service_program_key, service_months)
     values ('x', 'svc-x', 'service', 'inquiry', 1)$q$);
select pg_temp.expect_check('CPN-02#4.12 여섯 서비스만 고른다',
  $q$insert into public.coupons (title, slug, benefit_type, service_program_key, service_sessions)
     values ('x', 'svc-x', 'service', 'other', 1)$q$);
select pg_temp.expect_check('CPN-02#4.14 서비스 제공은 할인 크기를 저장하지 않는다',
  $q$insert into public.coupons (title, slug, benefit_type, service_program_key, service_sessions, discount_amount)
     values ('x', 'svc-x', 'service', 'inquiry', 1, 1000)$q$);
select pg_temp.expect_check('CPN-02#4.14 서비스 제공은 최소 주문 금액을 저장하지 않는다',
  $q$insert into public.coupons (title, slug, benefit_type, service_program_key, service_sessions, min_amount)
     values ('x', 'svc-x', 'service', 'inquiry', 1, 1000)$q$);
select pg_temp.expect_check('CPN-02#4.6 할인 쿠폰은 서비스 칸을 두지 않는다',
  $q$insert into public.coupons (title, slug, discount_amount, service_program_key)
     values ('x', 'svc-x', 1000, 'inquiry')$q$);

-- 받기
create function pg_temp.claim(p_account text, p_student text, p_slug text default null, p_code text default null) returns text
language sql as $$
  select public.fn_claim_service_coupon(
    pg_temp.u(p_account), pg_temp.u(p_student),
    case when p_slug is null then null else pg_temp.c(p_slug) end, p_code) ->> 'status'
$$;

select pg_temp.expect_text('CPN-02#4.19 학생은 본인이 받는다', pg_temp.claim('s1', 's1', 'svc-all'), 'claimed');
select pg_temp.expect_text('CPN-02#4.21 학부모가 같은 학생으로 다시 받으면 이미 받았다', pg_temp.claim('parent', 's1', 'svc-all'), 'already_claimed');
select pg_temp.expect_text('CPN-02#4.21 학부모는 다른 자녀에게 또 받는다', pg_temp.claim('parent', 's2', 'svc-all'), 'claimed');
select pg_temp.expect_text('CPN-02#4.19 연결되지 않은 학생으로는 받지 못한다', pg_temp.claim('parent', 's3', 'svc-all'), 'not_linked');
select pg_temp.expect_text('CPN-02#4.19 자녀 없는 학부모는 받지 못한다', pg_temp.claim('lonely', 'lonely', 'svc-all'), 'not_linked');
select pg_temp.expect_text('CPN-02#4.19 시간대 없는 학생은 받지 못한다', pg_temp.claim('notz', 'notz', 'svc-all'), 'no_time_zone');
select pg_temp.expect_text('CPN-02#4.7 코드 발행 쿠폰은 쿠폰 id 로 받지 못한다', pg_temp.claim('s1', 's1', 'svc-code'), 'not_found');

select pg_temp.expect_text('CPN-02#4.23 이용권은 받은 날 0시부터 N개월 뒤 0시까지다(학생 시간대)',
  (select format('%s %s %s %s %s %s',
      g.starts_at = public.fn_day_start(public.fn_local_date(now(), p.time_zone), p.time_zone),
      g.expires_at = public.fn_add_months(now(), 2, p.time_zone),
      g.granted_by, g.granted_sessions, g.granted_months, g.memo = pg_temp.c('svc-all')::text)
     from public.program_access_grants g join public.profiles p on p.id = g.profile_id
    where g.profile_id = pg_temp.u('s2') and g.program_key = 'inquiry'),
  't t promotion 3 2 t');
select pg_temp.expect_text('CPN-02#4.6 받으면 결제 없이 이용할 수 있게 된다',
  (select access_status from public.program_access where id = pg_temp.u('s1') and program_key = 'inquiry'), 'active');
select pg_temp.expect_text('CPN-02#4.25 받은 계정, 학생, 이용권, 시각을 남긴다',
  (select format('%s %s %s %s %s', r.order_id is null, r.discount_amount, r.user_id = pg_temp.u('parent'), r.grant_id is not null, r.created_at is not null)
     from public.coupon_redemptions r where r.coupon_id = pg_temp.c('svc-all') and r.student_id = pg_temp.u('s2')),
  't 0 t t t');

select pg_temp.expect_text('CPN-02#4.12 목표관리는 기간만 준다', pg_temp.claim('s1', 's1', 'svc-goal'), 'claimed');
select pg_temp.expect_text('CPN-02#4.12 목표관리 이용권은 회차가 없다',
  (select format('%s %s', granted_sessions is null, granted_months) from public.program_access_grants where profile_id = pg_temp.u('s1') and program_key = 'target'), 't 1');

select pg_temp.expect_text('CPN-05#3.2 서비스 제공 코드는 마이페이지에서 넣어 받는다', pg_temp.claim('s1', 's1', p_code => ' svccode '), 'claimed');
select pg_temp.expect_text('CPN-02#4.23 다시 넣으면 이미 받았다는 결과다', pg_temp.claim('s1', 's1', p_code => 'SVCCODE'), 'already_claimed');
select pg_temp.expect_text('CPN-02#4.24 발행 수량이 차면 소진이다', pg_temp.claim('s3', 's3', p_code => 'SVCCODE'), 'sold_out');
select pg_temp.expect_text('CPN-02#4.7 지정 발행 쿠폰은 코드로 받지 않는다', pg_temp.claim('s3', 's3', p_code => 'nope'), 'not_found');

create temp table cd (n int primary key, code text) on commit drop;
insert into cd select row_number() over (order by code), code from public.coupon_codes where coupon_id = pg_temp.c('svc-random');
select pg_temp.expect_text('CPN-05#2.5 선물쿠폰 코드 하나로 이용권 한 번을 받는다',
  pg_temp.claim('s1', 's1', p_code => (select code from cd where n = 1)), 'claimed');
select pg_temp.expect_text('CPN-05#2.5 쓴 코드는 다른 학생이 쓰지 못한다',
  pg_temp.claim('s3', 's3', p_code => (select code from cd where n = 1)), 'code_used');

-- 사용 기간, 상태, 대상
create function pg_temp.mk_svc(p_slug text, p_extra_cols text, p_extra_vals text) returns void
language plpgsql as $$
begin
  execute format($q$insert into public.coupons (title, slug, grant_type, benefit_type, service_program_key, service_sessions, max_uses_per_user%s)
    values (%L, %L, 'granted', 'service', 'selfeval', 1, 1%s)$q$, p_extra_cols, p_slug, p_slug, p_extra_vals);
end $$;
select pg_temp.mk_svc('svc-future', ', target_type, valid_from', ', ''all'', current_date + 3');
select pg_temp.mk_svc('svc-past', ', target_type, valid_until', ', ''all'', current_date - 3');
select pg_temp.mk_svc('svc-ended', ', target_type, ended_at, is_active', ', ''all'', now(), false');
select pg_temp.mk_svc('svc-issued', '', '');
select pg_temp.expect_text('CPN-02#4.22 사용 시작일 전에는 받지 못한다', pg_temp.claim('s1', 's1', 'svc-future'), 'not_available');
select pg_temp.expect_text('CPN-02#4.22 사용 기간이 지나면 받지 못한다', pg_temp.claim('s1', 's1', 'svc-past'), 'not_available');
select pg_temp.expect_text('CPN-02#4.28 종료한 쿠폰은 받지 못한다', pg_temp.claim('s1', 's1', 'svc-ended'), 'not_available');
select pg_temp.expect_text('CPN-02#4.20 대상이 아니면 받지 못한다', pg_temp.claim('parent', 's1', 'svc-issued'), 'not_eligible');
insert into public.coupon_grants (coupon_id, user_id, granted_by) values (pg_temp.c('svc-issued'), pg_temp.u('parent'), 'signup');
select pg_temp.expect_text('CPN-02#4.7 자동발급 지급만으로는 이용권이 생기지 않는다',
  (select count(*)::text from public.program_access_grants where program_key = 'selfeval'), '0');

-- 목록
create function pg_temp.list(p_account text) returns text
language sql as $$
  select coalesce(string_agg(format('%s:%s:%s', slug, coalesce(k, '-'), claimed), ' ' order by slug, k), '')
    from (select c.slug, fx.k, l.claimed
            from public.fn_service_coupon_list(pg_temp.u(p_account), 'Asia/Seoul') l
            join public.coupons c on c.id = l.coupon_id
            left join fx on fx.v = l.student_id
           where c.slug like 'svc-%') q
$$;
select pg_temp.expect_text('CPN-02#4.18 CPN-02#4.20 받기 쿠폰만, 받지 않은 자녀가 남은 동안 보인다(코드 쿠폰, 기간 밖, 다 받은 쿠폰은 없다)',
  pg_temp.list('parent'), 'svc-goal:s1:t svc-goal:s2:f svc-issued:s1:f svc-issued:s2:f');
select pg_temp.expect_text('CPN-02#4.19 자녀 없는 학부모에게도 목록은 보인다', pg_temp.list('lonely'), 'svc-all:-:f svc-goal:-:f');
select pg_temp.expect_text('CPN-02#4.20 계정이나 학생 어느 쪽이 대상이면 받는다', pg_temp.claim('parent', 's1', 'svc-issued'), 'claimed');

-- 결제 경로에는 나오지 않는다
create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;
select pg_temp.as_user(pg_temp.u('parent'));
select pg_temp.expect_text('CPN-02#4.15 결제 화면 쿠폰 목록에 없다(주문 포함)',
  (select count(*)::text from public.fn_usable_coupons(10000, pg_temp.u('s1'), null) l
     join public.coupons c on c.id = l.id where c.benefit_type = 'service'), '0');
select pg_temp.expect_text('CPN-02#4.16 결제 화면 코드 입력은 service_code 로 쓰지 못한다',
  (select format('%s %s', eligible, reason) from public.fn_coupon_by_code('SVCCODE', 10000, pg_temp.u('s1'), null)), 'f service_code');

insert into public.orders (
  id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, created_at,
  student_profile_id, parent_profile_id, approval_status, requested_at
) values (
  'svc-order-1', pg_temp.u('parent'), 'pending', 'svc-order-1', 10000, 0, 10000, 'svc@t.local', now(),
  pg_temp.u('s1'), pg_temp.u('parent'), 'requested', now()
);
do $$
begin
  perform public.fn_respond_enrollment('svc-order-1', true, null, array[pg_temp.c('svc-all'), pg_temp.c('svc-code')]);
end $$;
select pg_temp.expect_text('CPN-02#4.15 승인에서도 적용되지 않는다',
  (select format('%s %s', count(r.id), o.discount_amount) from public.orders o
     left join public.coupon_redemptions r on r.order_id = o.id where o.id = 'svc-order-1' group by o.id), '0 0');
select pg_temp.expect_text('CPN-02#4.15 결제 직전 재확인에도 없다',
  (select count(*)::text from public.fn_revalidate_order_coupons('svc-order-1')), '0');
select pg_temp.expect_text('CPN-02#4.25 주문 없는 줄도 총 발행 수량에 센다',
  public.fn_coupon_global_redeemed(pg_temp.c('svc-code'), now(), 'svc-order-1')::text, 'true');
select pg_temp.expect_text('CPN-02#4.25 주문 없는 줄도 계정의 사용에 센다',
  public.fn_coupon_is_redeemed(pg_temp.c('svc-all'), pg_temp.u('s1'), now(), 'svc-order-1')::text, 'true');

select pg_temp.expect_check('CPN-02#4.25 주문 없는 줄은 할인 금액이 0이다',
  $q$insert into public.coupon_redemptions (coupon_id, user_id, discount_amount) values (pg_temp.c('svc-all'), pg_temp.u('s3'), 100)$q$);

-- 받은 계정만 그 줄을 본다
create temp table seen (who text, n int) on commit drop;
grant insert on seen to authenticated;
select set_config('svc.s2', pg_temp.u('s2')::text, true);
select pg_temp.as_user(pg_temp.u('s2'));
set local role authenticated;
insert into seen select 's2', count(*) from public.coupon_redemptions where student_id = current_setting('svc.s2')::uuid;
reset role;
select pg_temp.expect_text('CPN-02#4.25 학부모가 받은 줄은 학생 사용 내역에 없다',
  (select n::text from seen where who = 's2'), '0');
select pg_temp.expect_text('받기 함수는 service_role 만 부른다',
  format('%s %s %s %s',
    has_function_privilege('anon', 'public.fn_claim_service_coupon(uuid,uuid,uuid,text)', 'execute'),
    has_function_privilege('authenticated', 'public.fn_claim_service_coupon(uuid,uuid,uuid,text)', 'execute'),
    has_function_privilege('authenticated', 'public.fn_service_coupon_list(uuid,text)', 'execute'),
    has_function_privilege('service_role', 'public.fn_claim_service_coupon(uuid,uuid,uuid,text)', 'execute')), 'f f f t');

-- 관리자 취소는 이용권을 거둔다
select pg_temp.mk_user('admin', 'student') as admin_id \gset
update public.profiles set role = 'admin' where id = :'admin_id';
select pg_temp.as_user(:'admin_id');
select pg_temp.expect_text('CPN-02#4.27 취소하면 이용권을 거둔다',
  (select format('%s %s', v.voided_at is not null, v.order_id is null) from public.fn_void_coupon_redemption(
    (select id from public.coupon_redemptions where coupon_id = pg_temp.c('svc-all') and student_id = pg_temp.u('s2')), '오발급') v), 't t');
select pg_temp.expect_text('CPN-02#4.27 거둔 이용권과 닫힌 이용 상태',
  (select format('%s %s %s', g.revoked_at is not null, g.revoke_reason, a.access_status)
     from public.program_access_grants g
     join public.program_access a on a.id = g.profile_id and a.program_key = g.program_key
    where g.profile_id = pg_temp.u('s2') and g.program_key = 'inquiry'), 't 오발급 inactive');
update public.coupons set ended_at = now(), is_active = false where slug = 'svc-all';
select pg_temp.expect_text('CPN-02#4.28 쿠폰을 종료해도 받은 이용권은 남는다',
  (select (revoked_at is null)::text from public.program_access_grants where profile_id = pg_temp.u('s1') and program_key = 'inquiry'), 'true');

-- 탈퇴해도 줄은 남는다
do $$
begin
  perform public.fn_delete_account(pg_temp.u('s2'));
  perform public.fn_delete_account(pg_temp.u('parent'));
  perform public.fn_delete_account(pg_temp.u('s1'));
end $$;
select pg_temp.expect_text('CPN-02#4.26 학생과 학부모가 탈퇴해도 받은 기록은 남는다',
  (select count(*)::text from public.coupon_redemptions where coupon_id = pg_temp.c('svc-all')), '2');

rollback;
