-- =====================================================================
-- 소속코드 SQL 스펙: fn_generate_tenant_code, fn_tenants_lock_code (PRD-02#6.8)
--
-- PRD-02#6.8: "가입 때 넣는 소속코드는 실제 운영대로 시스템이 자동으로 만드는 8자
-- 코드다. 형식이 정해져 있고 저장한 뒤에는 바꾸지 못한다."
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/tenant-code.spec.sql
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

-- sql 을 실행해 나는 SQLSTATE. 오류가 없으면 'ok'.
create function pg_temp.state_of(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- G1 PRD-02#6.8 시스템이 자동으로 만드는 8자 코드: 500번 만든 코드가 모두 8자이고
-- 허용 알파벳(0/O/1/I/L 제외 31자)만 쓴다.
do $$
declare
  v_bad int;
begin
  select count(*) into v_bad
  from generate_series(1, 500) g
  where public.fn_generate_tenant_code() !~ '^[A-HJ-KM-NP-Z2-9]{8}$';
  perform pg_temp.expect_text('G1 PRD-02#6.8 생성 코드는 8자 허용 알파벳', v_bad::text, '0');
end $$;

-- G2 PRD-02#6.8 자동 생성: 호출마다 다른 코드가 나온다(500번 중 서로 다른 값이 499개 이상).
do $$
declare
  v_distinct int;
begin
  select count(distinct public.fn_generate_tenant_code()) into v_distinct
  from generate_series(1, 500);
  perform pg_temp.expect_text('G2 PRD-02#6.8 생성 코드는 호출마다 다르다', (v_distinct >= 499)::text, 'true');
end $$;

-- G3 PRD-02#6.8 형식이 정해져 있다: 형식 밖 코드는 tenants 에 저장되지 않는다(23514).
select pg_temp.expect_text('G3 PRD-02#6.8 7자 코드는 저장 못 한다',
  pg_temp.state_of($q$insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values ('ABCDEFG', 'spec', '서울', '기관', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul'))$q$), '23514'); -- tz-literal-ok: 테스트 기관의 시간대
select pg_temp.expect_text('G3 PRD-02#6.8 0 이 든 8자 코드는 저장 못 한다',
  pg_temp.state_of($q$insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values ('ABCDEFG0', 'spec', '서울', '기관', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul'))$q$), '23514'); -- tz-literal-ok: 테스트 기관의 시간대
select pg_temp.expect_text('G3 PRD-02#6.8 소문자 8자 코드는 저장 못 한다',
  pg_temp.state_of($q$insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values ('abcdefgh', 'spec', '서울', '기관', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul'))$q$), '23514'); -- tz-literal-ok: 테스트 기관의 시간대

-- G4 PRD-02#6.8 저장한 뒤에는 바꾸지 못한다: 생성 코드로 저장하고 코드를 바꾸면
-- P0001, 코드는 그대로다. 이름 같은 다른 칸은 바뀐다.
create temp table spec_tenant (id uuid, code text) on commit drop;

insert into spec_tenant (id, code)
select id, code from public.tenants where false;

do $$
declare
  v_code text := public.fn_generate_tenant_code();
  v_id uuid;
begin
  insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values (v_code, 'spec', '서울', '기관', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')) -- tz-literal-ok: 테스트 기관의 시간대
  returning id into v_id;
  insert into spec_tenant values (v_id, v_code);
end $$;

select pg_temp.expect_text('G4 PRD-02#6.8 저장한 코드는 바꾸지 못한다(P0001)',
  pg_temp.state_of(format('update public.tenants set code = %L where id = %L', public.fn_generate_tenant_code(), (select id from spec_tenant))), 'P0001');

select pg_temp.expect_text('G4 PRD-02#6.8 바꾸려다 막힌 뒤에도 코드는 그대로다',
  (select t.code from public.tenants t join spec_tenant s on s.id = t.id), (select code from spec_tenant));

update public.tenants set name = 'spec-renamed' where id = (select id from spec_tenant);
select pg_temp.expect_text('G4 PRD-02#6.8 코드 말고 다른 칸은 바뀐다',
  (select name from public.tenants where id = (select id from spec_tenant)), 'spec-renamed');

-- G5 PRD-02#6.8 어떤 경로로도 못 바꾼다: service_role 로도 막힌다(예외 없음).
-- 역할을 바꾼 동안에는 pg_temp 도우미를 부를 수 없어서 예외를 직접 잡는다.
do $$
declare
  v_id uuid := (select id from spec_tenant);
  v_new text := public.fn_generate_tenant_code();
  v_state text := 'ok';
begin
  set local role service_role;
  begin
    update public.tenants set code = v_new where id = v_id;
  exception when others then
    v_state := sqlstate;
  end;
  reset role;
  perform pg_temp.expect_text('G5 PRD-02#6.8 service_role 도 코드를 못 바꾼다', v_state, 'P0001');
end $$;

rollback;
