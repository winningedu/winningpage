-- =====================================================================
-- 카카오 가입 자동 생성 비밀번호 SQL 스펙: fn_kakao_clear_generated_password 는
-- 카카오 연결이 있는 회원의 encrypted_password 만 비운다
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/kakao-clear-generated-password.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지
-- 않는다. 단언 실패는 예외로 터져 psql 이 비정상 종료(ON_ERROR_STOP)한다.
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

-- GoTrue 가 password 없는 createUser 에 만든 것처럼 비어 있지 않은 해시를 가진 Auth 사용자.
create function pg_temp.mk_auth(p_email text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid);

insert into fx values ('linked', pg_temp.mk_auth('linked@kakao-pw-spec.test'));
insert into fx values ('plain', pg_temp.mk_auth('plain@kakao-pw-spec.test'));
insert into public.kakao_links (user_id, kakao_id)
  values ((select v from fx where k = 'linked'), 9900000001);

-- 1) 처음에는 둘 다 비밀번호가 있다
select pg_temp.expect_text('연결 회원 처음 비밀번호',
  public.fn_user_has_password((select v from fx where k = 'linked'))::text, 'true');

-- 2) 카카오 연결이 있으면 비우고 true
select pg_temp.expect_text('연결 회원은 true',
  public.fn_kakao_clear_generated_password((select v from fx where k = 'linked'))::text, 'true');
select pg_temp.expect_text('비운 뒤 encrypted_password',
  (select encrypted_password from auth.users where id = (select v from fx where k = 'linked')), '');
select pg_temp.expect_text('비운 뒤 비밀번호 없음',
  public.fn_user_has_password((select v from fx where k = 'linked'))::text, 'false');

-- 3) 카카오 연결이 없는 회원의 비밀번호는 그대로이고 false
select pg_temp.expect_text('연결 없는 회원은 false',
  public.fn_kakao_clear_generated_password((select v from fx where k = 'plain'))::text, 'false');
select pg_temp.expect_text('연결 없는 회원 비밀번호 유지',
  public.fn_user_has_password((select v from fx where k = 'plain'))::text, 'true');

-- 4) 없는 회원은 false
select pg_temp.expect_text('없는 회원은 false',
  public.fn_kakao_clear_generated_password(gen_random_uuid())::text, 'false');

-- 5) service_role 만 실행한다
select pg_temp.expect_text(
  'anon 실행 불가',
  has_function_privilege('anon', 'public.fn_kakao_clear_generated_password(uuid)', 'execute')::text,
  'false'
);
select pg_temp.expect_text(
  'authenticated 실행 불가',
  has_function_privilege('authenticated', 'public.fn_kakao_clear_generated_password(uuid)', 'execute')::text,
  'false'
);
select pg_temp.expect_text(
  'service_role 실행',
  has_function_privilege('service_role', 'public.fn_kakao_clear_generated_password(uuid)', 'execute')::text,
  'true'
);

rollback;
