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

-- 여러 기관(tenant_ids)
create temp view two as
  select array_agg(v order by v) as sorted, array_agg(v order by v desc) as reversed from fx;

create function pg_temp.expect_targets(t text, p_name text, want uuid[]) returns void
language plpgsql as $$
declare
  got record;
begin
  select tenant_ids, tenant_id into strict got from public.program_categories where name = p_name;
  if got.tenant_ids is distinct from want or got.tenant_id is distinct from want[1] then
    raise exception '[FAIL] %: got % / %, want % / %', t, got.tenant_ids, got.tenant_id, want, want[1];
  end if;
  raise notice '[PASS] %', t;
end $$;

insert into public.program_categories (name, tenant_ids) select 'Spec Multi', reversed || reversed from two;
select pg_temp.expect_targets('두 기관은 겹침 없이 id 순으로 저장하고 첫 기관을 tenant_id 에 남긴다',
  'Spec Multi', (select sorted from two));

update public.program_categories set sort_order = 7 where name = 'Spec Multi';
select pg_temp.expect_targets('순서만 바꾸면 대상은 그대로다', 'Spec Multi', (select sorted from two));

update public.program_categories set tenant_ids = '{}' where name = 'Spec Multi';
select pg_temp.expect_targets('빈 배열은 공통(null)이고 tenant_id 도 비운다', 'Spec Multi', null);

update public.program_categories set tenant_ids = (select sorted from two) where name = 'Spec Multi';
update public.program_categories set tenant_ids = null where name = 'Spec Multi';
select pg_temp.expect_targets('공통으로 바꾸면 tenant_id 도 비운다', 'Spec Multi', null);

select pg_temp.expect_error('목록의 없는 기관은 거절한다',
  format($q$update public.program_categories set tenant_ids = array[%L, gen_random_uuid()] where name = 'Spec Multi'$q$,
    (select v from fx where k = 'A')), '23503');

insert into public.program_categories (name, tenant_id) select 'Spec Legacy', v from fx where k = 'A';
select pg_temp.expect_int('tenant_id 만 넣은 카드는 그대로 둔다', (
  select count(*) from public.program_categories
   where name = 'Spec Legacy' and tenant_ids is null and tenant_id = (select v from fx where k = 'A')), 1);

-- 본사는 nil UUID 다. 기관이 아니라서 존재를 검사하지 않고, 외래 키가 있는 tenant_id 에는 남기지 않는다.
create function pg_temp.expect_hq(t text, p_want uuid[], p_tenant uuid) returns void
language plpgsql as $$
declare
  got record;
begin
  select tenant_ids, tenant_id into strict got from public.program_categories where name = 'Spec Hq';
  if got.tenant_ids is distinct from p_want or got.tenant_id is distinct from p_tenant then
    raise exception '[FAIL] %: got % / %, want % / %', t, got.tenant_ids, got.tenant_id, p_want, p_tenant;
  end if;
  raise notice '[PASS] %', t;
end $$;

insert into public.program_categories (name, tenant_ids)
  values ('Spec Hq', array['00000000-0000-0000-0000-000000000000']::uuid[]);
select pg_temp.expect_hq('본사만 고르면 tenant_id 는 null 이다',
  array['00000000-0000-0000-0000-000000000000']::uuid[], null);

update public.program_categories
   set tenant_ids = array[(select v from fx where k = 'A'), '00000000-0000-0000-0000-000000000000'::uuid]
 where name = 'Spec Hq';
select pg_temp.expect_hq('본사와 기관은 둘 다 저장하고 tenant_id 에는 기관을 남긴다',
  array['00000000-0000-0000-0000-000000000000'::uuid, (select v from fx where k = 'A')],
  (select v from fx where k = 'A'));

select pg_temp.expect_error('본사와 없는 기관은 거절한다',
  $q$update public.program_categories set tenant_ids = array['00000000-0000-0000-0000-000000000000'::uuid, gen_random_uuid()] where name = 'Spec Hq'$q$, '23503');

do $$ begin raise notice '=== b2b-program-categories-target.spec: 전체 통과 ==='; end $$;

rollback;
