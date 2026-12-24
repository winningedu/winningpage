-- =====================================================================
-- 핵심 서비스 카드(program_categories) 노출 대상 SQL 스펙
-- 이름은 같은 노출 대상 안에서만 겹치지 않는다. 대상이 null 이면 공통이다.
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/b2b-program-categories-target.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다.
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

create function pg_temp.expect_error(t text, p_sql text, want text) returns void
language plpgsql as $$
declare
  v_state text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state is distinct from want then
      raise exception '[FAIL] %: sqlstate %, want %', t, v_state, want;
    end if;
    raise notice '[PASS] % = %', t, want;
    return;
  end;
  raise exception '[FAIL] %: 예외가 나지 않았다, want %', t, want;
end $$;

create temp table fx (k text primary key, v uuid);
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  select c, n, '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul') -- tz-literal-ok: 테스트 기관의 시간대
  from (values ('PCAAAAAA', 'spec-card-tenant-a'), ('PCBBBBBB', 'spec-card-tenant-b')) as t(c, n);
insert into fx select right(code, 1), id from public.tenants where code in ('PCAAAAAA', 'PCBBBBBB');

insert into public.program_categories (name) values ('Spec Card');
select pg_temp.expect_int('대상 없이 넣은 카드의 tenant_id 는 null 이다', (
  select count(*) from public.program_categories where name = 'Spec Card' and tenant_id is null), 1);

insert into public.program_categories (name, tenant_id) select 'Spec Card', v from fx;
select pg_temp.expect_int('같은 이름을 공통, 기관 A, 기관 B 에 하나씩 넣는다', (
  select count(*) from public.program_categories where name = 'Spec Card'), 3);

select pg_temp.expect_error('공통에 같은 이름은 거부된다',
  $q$insert into public.program_categories (name) values ('Spec Card')$q$, '23505');
select pg_temp.expect_error('같은 기관에 공백과 대소문자만 다른 이름은 거부된다',
  format($q$insert into public.program_categories (name, tenant_id) values ('  SPEC CARD ', %L)$q$,
    (select v from fx where k = 'A')), '23505');
select pg_temp.expect_error('없는 기관은 외래키로 거절된다',
  $q$insert into public.program_categories (name, tenant_id) values ('spec-bad', gen_random_uuid())$q$, '23503');

do $$ begin raise notice '=== b2b-program-categories-target.spec: 전체 통과 ==='; end $$;

rollback;
