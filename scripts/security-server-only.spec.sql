-- =====================================================================
-- 보안 후속 2단계(20261203053747_security_server_only.sql) 검증
--   increment_board_view: 하루 1회 중복 기준이 IP + 글 + 날짜이고 user-agent 를 보지 않는다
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

rollback;
