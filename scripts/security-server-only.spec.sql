-- =====================================================================
-- 보안 후속 2단계(20261203053747_security_server_only.sql) 검증
--   increment_board_view: 하루 1회 중복 기준이 IP + 글 + 날짜이고 user-agent 를 보지 않는다. 교육칼럼도 센다(20261224150425_board_view_galleries.sql)
--   권한: 서버 전용 함수에 anon, authenticated 가 닿지 않는다
--
-- 실행: psql "$db_url" -v ON_ERROR_STOP=1 -f scripts/security-server-only.spec.sql (CI db-migrations-ci.yml)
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

create function pg_temp.expect_bool(t text, got boolean, want boolean) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

-- ---------------------------------------------------------------------
-- increment_board_view: IP + 글 + 날짜
-- ---------------------------------------------------------------------
insert into public.company_news (id, title)
values ('00000000-0000-4000-8000-00000000c0de', 'security server only spec');

select set_config('request.headers', '{"x-forwarded-for":"203.0.113.7","user-agent":"ua-a"}', true);
select pg_temp.expect_int('첫 조회는 1',
  public.increment_board_view('company_news', '00000000-0000-4000-8000-00000000c0de', 'Asia/Seoul'), 1);
select set_config('request.headers', '{"x-forwarded-for":"203.0.113.7","user-agent":"ua-b"}', true);
select pg_temp.expect_int('같은 IP 가 user-agent 만 바꾸면 그대로 1',
  public.increment_board_view('company_news', '00000000-0000-4000-8000-00000000c0de', 'Asia/Seoul'), 1);
select pg_temp.expect_int('board_views 행도 늘지 않는다',
  (select count(*) from public.board_views where post_id = '00000000-0000-4000-8000-00000000c0de'), 1);
select set_config('request.headers', '{"x-forwarded-for":"203.0.113.8","user-agent":"ua-a"}', true);
select pg_temp.expect_int('다른 IP 는 새로 센다',
  public.increment_board_view('company_news', '00000000-0000-4000-8000-00000000c0de', 'Asia/Seoul'), 2);

-- ---------------------------------------------------------------------
-- increment_board_view: 교육칼럼(galleries)
-- ---------------------------------------------------------------------
insert into public.galleries (id, title, updated_at)
values ('00000000-0000-4000-8000-00000000ca11', 'security server only spec', '2020-01-01T00:00:00Z');
insert into public.galleries (id, title, is_active)
values ('00000000-0000-4000-8000-00000000ca12', 'security server only spec inactive', false);

select set_config('request.headers', '{"x-forwarded-for":"203.0.113.7","user-agent":"ua-a"}', true);
select pg_temp.expect_int('칼럼 첫 조회는 1',
  public.increment_board_view('galleries', '00000000-0000-4000-8000-00000000ca11', 'Asia/Seoul'), 1);
select pg_temp.expect_int('칼럼도 같은 사람은 그대로 1',
  public.increment_board_view('galleries', '00000000-0000-4000-8000-00000000ca11', 'Asia/Seoul'), 1);
select pg_temp.expect_bool('조회수만 바뀌면 updated_at 은 그대로다',
  (select updated_at = '2020-01-01T00:00:00Z' from public.galleries where id = '00000000-0000-4000-8000-00000000ca11'), true);
select pg_temp.expect_int('비활성 칼럼은 0',
  public.increment_board_view('galleries', '00000000-0000-4000-8000-00000000ca12', 'Asia/Seoul'), 0);
select pg_temp.expect_int('비활성 칼럼은 세지 않는다',
  (select view_count from public.galleries where id = '00000000-0000-4000-8000-00000000ca12'), 0);

-- ---------------------------------------------------------------------
-- 함수 권한
-- ---------------------------------------------------------------------
select pg_temp.expect_bool('anon 은 increment_board_view 를 실행하지 못한다',
  has_function_privilege('anon', 'public.increment_board_view(text, uuid, text)', 'execute'), false);
select pg_temp.expect_bool('authenticated 는 increment_board_view 를 실행하지 못한다',
  has_function_privilege('authenticated', 'public.increment_board_view(text, uuid, text)', 'execute'), false);
select pg_temp.expect_bool('service_role 은 increment_board_view 를 실행한다',
  has_function_privilege('service_role', 'public.increment_board_view(text, uuid, text)', 'execute'), true);

select pg_temp.expect_bool('anon 은 check_email_signup_state 를 실행하지 못한다',
  has_function_privilege('anon', 'public.check_email_signup_state(text)', 'execute'), false);
select pg_temp.expect_bool('authenticated 는 check_email_signup_state 를 실행하지 못한다',
  has_function_privilege('authenticated', 'public.check_email_signup_state(text)', 'execute'), false);
select pg_temp.expect_bool('service_role 은 check_email_signup_state 를 실행한다',
  has_function_privilege('service_role', 'public.check_email_signup_state(text)', 'execute'), true);

-- ---------------------------------------------------------------------
-- 서버 라우트로 옮긴 쓰기: authenticated 쓰기 정책이 없고 읽기 정책은 남는다
-- ---------------------------------------------------------------------
select pg_temp.expect_int('activity_records 에 authenticated 쓰기 정책이 없다',
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'activity_records'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and roles && array['authenticated', 'public']::name[]), 0);
select pg_temp.expect_int('student_profiles 에 authenticated 쓰기 정책이 없다',
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'student_profiles'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and roles && array['authenticated', 'public']::name[]), 0);
select pg_temp.expect_int('두 표의 읽기 정책은 남는다',
  (select count(*) from pg_policies
    where schemaname = 'public'
      and policyname in ('activity_records select own linked admin', 'student_profiles select own linked admin')), 2);

-- ---------------------------------------------------------------------
-- 직접 입력 활동 학생당 120개 (WC110)
-- ---------------------------------------------------------------------
create function pg_temp.mk_student() returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
  v_email text := 'cap-' || v_id::text || '@spec.test';
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    v_email, '', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, email, member_type, time_zone)
  values (v_id, v_email, 'user', v_email, 'student', 'Asia/Seoul')
  on conflict (id) do nothing;
  return v_id;
end $$;

create temp table cap_fx as select pg_temp.mk_student() as student;

insert into public.activity_records (profile_id, source_program, status)
select (select student from cap_fx), 'manual', 'draft' from generate_series(1, 119);
insert into public.activity_records (profile_id, source_program, status)
values ((select student from cap_fx), 'manual', 'draft');
select pg_temp.expect_int('120번째 직접 입력까지는 들어간다',
  (select count(*) from public.activity_records
    where profile_id = (select student from cap_fx) and source_program = 'manual'), 120);

do $$
begin
  insert into public.activity_records (profile_id, source_program, status)
  values ((select student from cap_fx), 'manual', 'draft');
  raise exception '[FAIL] 121번째 직접 입력이 들어갔다';
exception when sqlstate 'WC110' then
  raise notice '[PASS] 121번째 직접 입력은 WC110';
end $$;

select pg_temp.expect_int('거절된 행은 남지 않는다',
  (select count(*) from public.activity_records
    where profile_id = (select student from cap_fx) and source_program = 'manual'), 120);

-- 수정으로 한도를 건너뛰지 못한다.
create temp table cap_fx2 as select pg_temp.mk_student() as other;
insert into public.activity_records (profile_id, source_program, status)
values ((select other from cap_fx2), 'manual', 'draft');
insert into public.activity_records (profile_id, source_program, status)
values ((select student from cap_fx), 'self', 'draft');

do $$
begin
  update public.activity_records set profile_id = (select student from cap_fx)
   where profile_id = (select other from cap_fx2) and source_program = 'manual';
  raise exception '[FAIL] 다른 학생의 직접 입력 행을 120개인 학생에게 옮겼다';
exception when sqlstate 'WC110' then
  raise notice '[PASS] 120개인 학생에게 직접 입력 행을 옮기면 WC110';
end $$;

do $$
begin
  update public.activity_records set source_program = 'manual'
   where profile_id = (select student from cap_fx) and source_program = 'self';
  raise exception '[FAIL] 120개인 학생의 다른 행을 직접 입력으로 바꿨다';
exception when sqlstate 'WC110' then
  raise notice '[PASS] 120개인 학생의 행을 직접 입력으로 바꾸면 WC110';
end $$;

update public.activity_records set topic = 'edited'
 where id = (select id from public.activity_records
              where profile_id = (select student from cap_fx) and source_program = 'manual' limit 1);
update public.activity_records set source_program = 'manual', topic = 'same'
 where id = (select id from public.activity_records
              where profile_id = (select student from cap_fx) and source_program = 'manual' limit 1);
select pg_temp.expect_int('120개인 학생의 직접 입력 행을 고치는 것은 막지 않는다',
  (select count(*) from public.activity_records
    where profile_id = (select student from cap_fx) and source_program = 'manual' and topic = 'same'), 1);
select pg_temp.expect_int('옮기기와 바꾸기가 거절돼 직접 입력 행은 그대로 120개다',
  (select count(*) from public.activity_records
    where profile_id = (select student from cap_fx) and source_program = 'manual'), 120);

rollback;
