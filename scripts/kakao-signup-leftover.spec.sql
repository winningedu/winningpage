-- =====================================================================
-- 카카오 가입 잔여물 SQL 스펙: fn_kakao_signup_leftover 는 이메일 가입 잔여물만 ok 다
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/kakao-signup-leftover.spec.sql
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

-- 이메일 가입이 만든 것과 같은 Auth 사용자(비밀번호 없음, 메타데이터 없음).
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
    p_email, '', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  return v_id;
end $$;

create function pg_temp.mk_profile(p_id uuid, p_email text, p_role text, p_member_type text) returns void
language sql as $$
  insert into public.profiles (id, name, role, email, member_type, time_zone)
  values (p_id, p_email, p_role, p_email, p_member_type, 'Asia/Seoul');
$$;

create function pg_temp.outcome(p_email text) returns text
language sql as $$ select public.fn_kakao_signup_leftover(p_email)->>'outcome' $$;

create temp table fx (k text primary key, v uuid);

-- 1) 없는 이메일, 빈 이메일
select pg_temp.expect_text('없는 이메일', pg_temp.outcome('nobody@kakao-spec.test'), 'none');
select pg_temp.expect_text('빈 이메일', pg_temp.outcome('  '), 'none');

-- 2) 프로필 없는 이메일 가입 잔여물: ok, 대소문자와 공백을 무시한다
insert into fx values ('left_a', pg_temp.mk_auth('left-a@kakao-spec.test'));
select pg_temp.expect_text('프로필 없는 잔여물', pg_temp.outcome('left-a@kakao-spec.test'), 'ok');
select pg_temp.expect_text(
  '잔여물 user_id',
  public.fn_kakao_signup_leftover(' LEFT-A@Kakao-Spec.test ')->>'user_id',
  (select v::text from fx where k = 'left_a')
);

-- 3) 회원 유형 없는 기본 프로필(가입 중단): ok
insert into fx values ('left_b', pg_temp.mk_auth('left-b@kakao-spec.test'));
select pg_temp.mk_profile((select v from fx where k = 'left_b'), 'left-b@kakao-spec.test', 'user', null);
select pg_temp.expect_text('회원 유형 없는 기본 프로필', pg_temp.outcome('left-b@kakao-spec.test'), 'ok');

-- 4) 관리자 초대 모양(회원 유형 없는 프로필 + admin_members): refused
insert into fx values ('staff', pg_temp.mk_auth('staff@kakao-spec.test'));
select pg_temp.mk_profile((select v from fx where k = 'staff'), 'staff@kakao-spec.test', 'user', null);
insert into public.admin_members (profile_id) values ((select v from fx where k = 'staff'));
select pg_temp.expect_text('관리자 초대 계정', pg_temp.outcome('staff@kakao-spec.test'), 'refused');

-- 5) 선생님 행이 있는 계정: refused
insert into fx values ('teacher', pg_temp.mk_auth('teacher@kakao-spec.test'));
select pg_temp.mk_profile((select v from fx where k = 'teacher'), 'teacher@kakao-spec.test', 'user', null);
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values ('KKSPECAA', 'kakao-spec', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into public.teachers (tenant_id, name, phone, role, login_id, profile_id)
  values (
    (select id from public.tenants where code = 'KKSPECAA'),
    '김교사', '01077770001', 'homeroom', 'KKSPECAATEACHR', (select v from fx where k = 'teacher')
  );
select pg_temp.expect_text('선생님 계정', pg_temp.outcome('teacher@kakao-spec.test'), 'refused');

-- 6) 기본값이 아닌 role(관리자): refused
insert into fx values ('admin_role', pg_temp.mk_auth('admin-role@kakao-spec.test'));
select pg_temp.mk_profile((select v from fx where k = 'admin_role'), 'admin-role@kakao-spec.test', 'admin', null);
select pg_temp.expect_text('role admin', pg_temp.outcome('admin-role@kakao-spec.test'), 'refused');

-- 7) 가입을 마친 프로필: refused
insert into fx values ('member', pg_temp.mk_auth('member@kakao-spec.test'));
select pg_temp.mk_profile((select v from fx where k = 'member'), 'member@kakao-spec.test', 'user', 'student');
select pg_temp.expect_text('가입을 마친 회원', pg_temp.outcome('member@kakao-spec.test'), 'refused');

-- 8) service_role 만 실행한다
select pg_temp.expect_text(
  'anon 실행 불가',
  has_function_privilege('anon', 'public.fn_kakao_signup_leftover(text)', 'execute')::text,
  'false'
);
select pg_temp.expect_text(
  'authenticated 실행 불가',
  has_function_privilege('authenticated', 'public.fn_kakao_signup_leftover(text)', 'execute')::text,
  'false'
);
select pg_temp.expect_text(
  'service_role 실행',
  has_function_privilege('service_role', 'public.fn_kakao_signup_leftover(text)', 'execute')::text,
  'true'
);

rollback;
