-- =====================================================================
-- 보안 후속 1단계(20261203051649_security_ip_limits.sql) 검증
--   fn_take_ip_attempt: IP 당 시간 창 안의 시도 한도(WC109), IPv6 /64 묶음, 창 지난 기록 정리, 입력 검사
--   권한: 시도 테이블과 함수에 anon, authenticated 가 닿지 않는다
--
-- 실행: psql "$db_url" -v ON_ERROR_STOP=1 -f scripts/security-ip-limits.spec.sql (CI db-migrations-ci.yml)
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

create function pg_temp.expect_error(t text, stmt text, want_state text) returns void
language plpgsql as $$
begin
  execute stmt;
  raise exception '[FAIL] %: 오류 없이 끝났다', t;
exception when others then
  if sqlstate is distinct from want_state then
    raise exception '[FAIL] %: sqlstate %, want % (%)', t, sqlstate, want_state, sqlerrm;
  end if;
  raise notice '[PASS] % (%)', t, want_state;
end $$;

-- ---------------------------------------------------------------------
-- 한도
-- ---------------------------------------------------------------------
select public.fn_take_ip_attempt('spec', '198.51.100.1', 2, 3600);
select public.fn_take_ip_attempt('spec', '198.51.100.1', 2, 3600);
select pg_temp.expect_error('한도 2 에서 세 번째 시도는 WC109',
  $q$select public.fn_take_ip_attempt('spec', '198.51.100.1', 2, 3600)$q$, 'WC109');
select pg_temp.expect_int('거절된 시도는 기록하지 않는다',
  (select count(*) from public.ip_attempts where scope = 'spec' and ip = '198.51.100.1'), 2);

select public.fn_take_ip_attempt('spec', '198.51.100.2', 2, 3600);
select public.fn_take_ip_attempt('spec-other', '198.51.100.1', 2, 3600);
select pg_temp.expect_int('다른 IP 와 다른 범위는 따로 센다',
  (select count(*) from public.ip_attempts where ip = '198.51.100.2' or scope = 'spec-other'), 2);

-- 창이 지난 기록은 세지 않고, 그 범위의 창 지난 행은 호출 때 지운다(다른 IP 것도).
update public.ip_attempts set attempted_at = now() - interval '2 hours' where scope = 'spec';
select public.fn_take_ip_attempt('spec', '198.51.100.1', 2, 3600);
select pg_temp.expect_int('창이 지난 이 범위의 행은 IP 와 상관없이 지우고 새 시도 하나만 남는다',
  (select count(*) from public.ip_attempts where scope = 'spec'), 1);
select pg_temp.expect_int('다른 범위의 행은 그대로다',
  (select count(*) from public.ip_attempts where scope = 'spec-other'), 1);

-- ---------------------------------------------------------------------
-- IPv6 /64
-- ---------------------------------------------------------------------
select public.fn_take_ip_attempt('spec-v6', '2001:db8:1:2::a', 2, 3600);
select public.fn_take_ip_attempt('spec-v6', '2001:db8:1:2:ffff::b', 2, 3600);
select pg_temp.expect_error('같은 /64 안의 다른 주소는 같은 키로 세어 세 번째가 WC109',
  $q$select public.fn_take_ip_attempt('spec-v6', '2001:db8:1:2::c', 2, 3600)$q$, 'WC109');
select public.fn_take_ip_attempt('spec-v6', '2001:db8:1:3::a', 2, 3600);
select pg_temp.expect_int('다른 /64 는 따로 센다',
  (select count(*) from public.ip_attempts where scope = 'spec-v6' and ip = '2001:db8:1:3::/64'), 1);
select pg_temp.expect_int('IPv6 키는 /64 대역 글자다',
  (select count(*) from public.ip_attempts where scope = 'spec-v6' and ip = '2001:db8:1:2::/64'), 2);

select public.fn_take_ip_attempt('spec-v4m', '::ffff:198.51.100.7', 1, 3600);
select public.fn_take_ip_attempt('spec-v4m', '::ffff:198.51.100.8', 1, 3600);
select pg_temp.expect_int('IPv4 를 담은 IPv6 는 /64 로 묶지 않고 주소마다 센다',
  (select count(*) from public.ip_attempts where scope = 'spec-v4m'), 2);

select public.fn_take_ip_attempt('spec-raw', 'not-an-ip', 1, 3600);
select pg_temp.expect_int('주소가 아닌 값은 글자 그대로 센다',
  (select count(*) from public.ip_attempts where scope = 'spec-raw' and ip = 'not-an-ip'), 1);

-- ---------------------------------------------------------------------
-- 입력 검사
-- ---------------------------------------------------------------------
select pg_temp.expect_error('빈 IP 는 22023',
  $q$select public.fn_take_ip_attempt('spec', ' ', 2, 3600)$q$, '22023');
select pg_temp.expect_error('빈 범위는 22023',
  $q$select public.fn_take_ip_attempt('', '198.51.100.1', 2, 3600)$q$, '22023');
select pg_temp.expect_error('한도 0 은 22023',
  $q$select public.fn_take_ip_attempt('spec', '198.51.100.1', 0, 3600)$q$, '22023');

-- ---------------------------------------------------------------------
-- 권한
-- ---------------------------------------------------------------------
select pg_temp.expect_bool('anon 은 ip_attempts 를 읽지 못한다',
  has_table_privilege('anon', 'public.ip_attempts', 'select'), false);
select pg_temp.expect_bool('authenticated 는 ip_attempts 에 쓰지 못한다',
  has_table_privilege('authenticated', 'public.ip_attempts', 'insert'), false);
select pg_temp.expect_bool('ip_attempts 는 RLS 가 켜져 있다',
  (select relrowsecurity from pg_class where oid = 'public.ip_attempts'::regclass), true);
select pg_temp.expect_bool('anon 은 fn_take_ip_attempt 를 실행하지 못한다',
  has_function_privilege('anon', 'public.fn_take_ip_attempt(text, text, integer, integer)', 'execute'), false);
select pg_temp.expect_bool('authenticated 는 fn_take_ip_attempt 를 실행하지 못한다',
  has_function_privilege('authenticated', 'public.fn_take_ip_attempt(text, text, integer, integer)', 'execute'), false);
select pg_temp.expect_bool('service_role 은 fn_take_ip_attempt 를 실행한다',
  has_function_privilege('service_role', 'public.fn_take_ip_attempt(text, text, integer, integer)', 'execute'), true);

rollback;
