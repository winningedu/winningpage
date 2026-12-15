-- =====================================================================
-- UTC 이관 U-schoolyear: 학년도를 기관 시간대로 판정하는 fn_school_year SQL 스펙
--
-- 실행: scripts/run-unit-spec 류 러너가 마이그레이션과 함께 한 트랜잭션으로 돌린다.
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터진다.
-- =====================================================================
begin;

create function pg_temp.expect_int(t text, got bigint, want bigint) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

-- 서울 기관: 2026-02-28T16:00Z 는 현지 3월 1일 01:00 이라 2026학년도다.
select pg_temp.expect_int('서울은 2/28 16:00Z 에 2026학년도',
  public.fn_school_year('2026-02-28 16:00:00+00', 'Asia/Seoul'), 2026);
-- 로스앤젤레스 기관: 같은 순간이 현지 2월 28일 08:00 이라 2025학년도다.
select pg_temp.expect_int('로스앤젤레스는 같은 순간에 2025학년도',
  public.fn_school_year('2026-02-28 16:00:00+00', 'America/Los_Angeles'), 2025);
select pg_temp.expect_int('로스앤젤레스는 현지 3/1 00:00 에 2026학년도',
  public.fn_school_year('2026-03-01 08:00:00+00', 'America/Los_Angeles'), 2026);

-- 서울 기준: 3월 1일 00:00 현지에 새 학년도가 시작한다(옛 fn_school_year_kst 와 같은 경계).
select pg_temp.expect_int('2026-03-01 00:00 서울은 2026학년도',
  public.fn_school_year('2026-03-01 00:00:00+09', 'Asia/Seoul'), 2026);
select pg_temp.expect_int('2026-02-28 23:59 서울은 2025학년도',
  public.fn_school_year('2026-02-28 23:59:59+09', 'Asia/Seoul'), 2025);
select pg_temp.expect_int('2026-01-01 00:00 서울은 2025학년도',
  public.fn_school_year('2026-01-01 00:00:00+09', 'Asia/Seoul'), 2025);
select pg_temp.expect_int('2026-12-31 23:59 서울은 2026학년도',
  public.fn_school_year('2026-12-31 23:59:59+09', 'Asia/Seoul'), 2026);

-- 옛 KST 학년도 함수는 지워졌다.
select pg_temp.expect_int('fn_school_year_kst 가 없다',
  (to_regprocedure('public.fn_school_year_kst(timestamptz)') is not null)::int, 0);

-- 시간대와 학년도에는 기본값이 없다(소유자 결정 2026-12-15).
select pg_temp.expect_int('tenants.time_zone, school_year 에 기본값이 없다',
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'tenants'
      and column_name in ('time_zone', 'school_year') and column_default is not null), 0);
select pg_temp.expect_int('옛 4인자 fn_create_tenant 가 없다',
  (to_regprocedure('public.fn_create_tenant(text, text, text, text)') is not null)::int, 0);
select pg_temp.expect_int('anon 은 fn_create_tenant 를 실행하지 못한다',
  has_function_privilege('anon', 'public.fn_create_tenant(text, text, text, text, text)', 'execute')::int, 0);
select pg_temp.expect_int('authenticated 는 fn_create_tenant 를 실행한다',
  has_function_privilege('authenticated', 'public.fn_create_tenant(text, text, text, text, text)', 'execute')::int, 1);

do $$
begin
  insert into public.tenants (code, name, region, org_type, tier, school_year)
  values ('U5AAAAAA', 'u-school-year', '서울', '학원', 'B', 2026);
  raise exception '[FAIL] time_zone 없이 tenants insert 가 통과했다';
exception when not_null_violation then
  raise notice '[PASS] time_zone 없이 tenants insert 는 실패한다';
end $$;

-- fn_create_tenant 는 받은 시간대를 저장하고 그 시간대로 school_year 를 채운다.
do $$
declare
  v_uid uuid := gen_random_uuid();
  v_role uuid;
  v_row public.tenants;
  v_zone text;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'usy-admin@t.local', 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb);
  insert into public.profiles (id, name, role, email, member_type, time_zone)
  values (v_uid, 'usy-admin', 'user', 'usy-admin@t.local', 'teacher', 'Europe/Paris') -- tz-literal-ok: 테스트 계정의 시간대 값
  on conflict (id) do nothing;
  insert into public.admin_roles (name, is_super) values ('usy-super', true) returning id into v_role;
  insert into public.admin_members (profile_id, status, role_id) values (v_uid, 'active', v_role);
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  foreach v_zone in array array[null, '', '   ', 'KST', 'Not/AZone'] loop
    begin
      perform public.fn_create_tenant('u-school-year-bad', '서울', '학원', 'B', v_zone);
      raise exception '[FAIL] fn_create_tenant 가 시간대 % 를 받았다', quote_nullable(v_zone);
    exception when invalid_parameter_value then
      raise notice '[PASS] fn_create_tenant 는 시간대 % 를 거절한다', quote_nullable(v_zone);
    end;
  end loop;

  v_row := public.fn_create_tenant('u-school-year-2', '서울', '학원', 'B', 'America/Los_Angeles');
  if v_row.time_zone is distinct from 'America/Los_Angeles'
     or v_row.school_year is distinct from public.fn_school_year(now(), 'America/Los_Angeles') then
    raise exception '[FAIL] fn_create_tenant time_zone %, school_year %', v_row.time_zone, v_row.school_year;
  end if;
  raise notice '[PASS] fn_create_tenant 는 받은 시간대와 그 학년도를 저장한다';
end $$;

do $$ begin raise notice '=== utc-school-year.spec: 전체 통과 ==='; end $$;

rollback;
