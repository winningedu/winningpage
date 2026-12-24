-- =====================================================================
-- 프로필 시간대에는 기본값이 없다 (소유자 결정 2026-12-15, CPN-03#3.7)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/profile-time-zone.spec.sql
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

create function pg_temp.expect_error(t text, q text, want text) returns void
language plpgsql as $$
declare
  v_state text;
  v_message text;
begin
  begin
    execute q;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
    if want in (v_state, v_message) then
      raise notice '[PASS] % raised %', t, want;
      return;
    end if;
    raise exception '[FAIL] %: got % %, want %', t, v_state, v_message, want;
  end;
  raise exception '[FAIL] %: no error, want %', t, want;
end $$;

create function pg_temp.new_auth(p_email text, p_meta jsonb default '{}'::jsonb) returns uuid
language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, 'x', now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, p_meta)
  returning id;
$$;

insert into public.app_settings (key, value) values ('signup_enabled', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;

select pg_temp.expect_text('profiles.time_zone 에 열 기본값이 없다 (CPN-03#3.7)',
  (select column_default from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'time_zone'), null);

select pg_temp.expect_text('profiles.time_zone 은 NOT NULL 이다 (CPN-03#3.7)',
  (select is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'time_zone'), 'NO');

select pg_temp.expect_error('시간대 없는 학부모는 저장할 수 없다 (CPN-03#3.7)', format(
  $q$insert into public.profiles (id, name, role, member_type, email) values (%L, 'p', 'user', 'parent', 'tz-p@t.local')$q$,
  pg_temp.new_auth('tz-p@t.local')), '23502');

-- 위닝 가입 RPC
create function pg_temp.winning_signup(p_id uuid, p_email text) returns jsonb
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  return public.complete_signup_profile('학부모', p_email, '', p_email, '', '', '', 'parent', true, true, false, false, false, false);
end $$;

select pg_temp.expect_error('위닝 가입 RPC: 시간대 메타데이터가 없으면 거절한다 (CPN-03#3.7)', format(
  'select pg_temp.winning_signup(%L, %L)', pg_temp.new_auth('tz-w1@t.local'), 'tz-w1@t.local'), 'time_zone_required');
select pg_temp.expect_error('위닝 가입 RPC: 틀린 시간대는 거절한다 (CPN-03#3.7)', format(
  'select pg_temp.winning_signup(%L, %L)', pg_temp.new_auth('tz-w2@t.local', '{"time_zone":"KST"}'), 'tz-w2@t.local'), 'time_zone_required');

-- 스쿨멘토 학생 가입 RPC
select pg_temp.expect_error('학생 가입 RPC: 시간대 메타데이터가 없으면 거절한다 (CPN-03#3.7)', format(
  $q$select public.fn_student_signup(%L, null, '학생', null, '010-0000-0000', date '2008-01-01', '남', null, '1', null, null, null, null, null, null, false, null, true, true, false)$q$,
  pg_temp.new_auth('tz-s@t.local')), 'time_zone_required');

-- dev 의 auth.users 트리거(handle_new_user). 트리거는 이 스펙 안에서만 붙였다 뗀다.
create trigger zz_spec_handle_new_user after insert on auth.users
  for each row execute function public.handle_new_user();
select pg_temp.new_auth('tz-t1@t.local');
select pg_temp.new_auth('tz-t2@t.local', '{"time_zone":"Asia/Tokyo"}');
select pg_temp.expect_text('handle_new_user: 시간대를 모르면 행을 만들지 않는다 (CPN-03#3.7)',
  (select count(*)::text from public.profiles where email = 'tz-t1@t.local'), '0');
select pg_temp.expect_text('handle_new_user: 메타데이터 시간대로 행을 만든다 (CPN-03#3.7)',
  (select time_zone from public.profiles where email = 'tz-t2@t.local'), 'Asia/Tokyo');
drop trigger zz_spec_handle_new_user on auth.users;

-- 교사 계정 재발급은 이미 있는 행을 고치므로 시간대 없이도 된다.
create temp table tz_ids on commit drop as
  with t as (
    insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
    values ('TZSPEC22', 'tz-spec', '서울', '기관', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')) returning id -- tz-literal-ok: 테스트 기관의 시간대
  )
  select id as tenant_id, pg_temp.new_auth('tz-teacher@t.local') as profile_id from t;
insert into public.profiles (id, name, role, member_type, username, tenant_id, time_zone)
  select profile_id, '교사', 'user', 'teacher', 'TZSPEC22AAAAAA', tenant_id, 'Europe/Paris' from tz_ids;
create temp table tz_teacher on commit drop as
  with t as (
    insert into public.teachers (tenant_id, name, phone, role, profile_id, login_id)
    select tenant_id, '교사', '01011112222', 'homeroom', profile_id, 'TZSPEC22AAAAAA' from tz_ids returning id
  )
  select id from t;
select public.fn_teacher_attach_account((select id from tz_teacher), (select profile_id from tz_ids), 'TZSPEC22AAAAAA', 'hash');
select pg_temp.expect_text('교사 재발급: 저장된 시간대를 그대로 둔다 (CPN-03#3.7)',
  (select time_zone from public.profiles where id = (select profile_id from tz_ids)), 'Europe/Paris');

-- 관리자 초대(apps/api/_routes/admin/invite-member.ts)가 쓰는 문장. NOT NULL 은 충돌 판정보다 먼저 보므로
-- 행이 있어도 시간대를 실어야 하고, 있는 행의 시간대는 ON CONFLICT DO NOTHING 이라 그대로다.
select pg_temp.expect_error('초대 프로필 insert 는 시간대가 없으면 실패한다 (CPN-03#3.7)',
  format($$insert into public.profiles (id, email, name, role) values (%L, 'a@t.local', 'a', 'user') on conflict (id) do nothing$$,
    (select profile_id from tz_ids)), '23502');
insert into public.profiles (id, email, name, role, time_zone)
  select profile_id, 'a@t.local', 'a', 'user', 'America/Chicago' from tz_ids
  on conflict (id) do nothing;
select pg_temp.expect_text('초대를 다시 해도 저장된 시간대를 그대로 둔다 (CPN-03#3.7)',
  (select time_zone from public.profiles where id = (select profile_id from tz_ids)), 'Europe/Paris');

rollback;
