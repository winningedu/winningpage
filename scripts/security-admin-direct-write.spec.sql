-- =====================================================================
-- 관리자 표, profiles, 접근 기록의 직접 쓰기 닫기 SQL 스펙 (AUD-C)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/security-admin-direct-write.spec.sql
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

create function pg_temp.expect_text(t text, got text, want text) returns void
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

create function pg_temp.mk_user(p_email text, p_role text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, email, time_zone)
  values (v_id, p_email, p_role, p_email, 'Asia/Seoul')
  on conflict (id) do update set role = excluded.role;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid);
grant select on fx to authenticated;
insert into fx values
  ('super', pg_temp.mk_user('aud-c-super@t.local', 'user')),
  ('other', pg_temp.mk_user('aud-c-other@t.local', 'user')),
  ('invited', pg_temp.mk_user('aud-c-invited@t.local', 'user')),
  ('role', gen_random_uuid());
create function pg_temp.fx(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

insert into public.admin_resources (key, group_title, label) values ('audcMenu', '시험', '시험 메뉴');
insert into public.admin_roles (id, name, is_super) values (pg_temp.fx('role'), 'aud-c-super', true);
insert into public.admin_members (profile_id, role_id, status) values
  (pg_temp.fx('super'), pg_temp.fx('role'), 'active'),
  (pg_temp.fx('invited'), pg_temp.fx('role'), 'invited');

-- ---------------------------------------------------------------------
-- 1. 권한: 브라우저 롤은 관리자 표 5개와 접근 기록을 읽기만 한다(anon 은 아무것도 없다)
-- ---------------------------------------------------------------------
create temp table admin_tables (name text);
insert into admin_tables values
  ('admin_members'), ('admin_roles'), ('admin_role_permissions'),
  ('admin_member_permissions'), ('admin_resources'), ('admin_access_logs');

select pg_temp.expect_text('AUD-C 관리자 표와 접근 기록의 브라우저 권한은 authenticated SELECT 뿐',
  (select coalesce(string_agg(distinct grantee || ':' || privilege_type, ',' order by grantee || ':' || privilege_type), '-')
     from information_schema.role_table_grants
    where table_schema = 'public' and table_name in (select name from admin_tables)
      and grantee in ('anon', 'authenticated', 'PUBLIC')),
  'authenticated:SELECT');
select pg_temp.expect_int('AUD-C 여섯 표 모두 authenticated SELECT 가 남는다',
  (select count(*) from admin_tables
    where has_table_privilege('authenticated', 'public.' || name, 'select')), 6);
select pg_temp.expect_int('AUD-C 여섯 표의 정책은 SELECT 뿐',
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename in (select name from admin_tables) and cmd <> 'SELECT'), 0);
select pg_temp.expect_text('AUD-C profiles 의 쓰기 정책은 본인 UPDATE 하나',
  (select string_agg(policyname, ',' order by policyname) from pg_policies
    where schemaname = 'public' and tablename = 'profiles' and cmd <> 'SELECT'),
  'profiles_update_own');
select pg_temp.expect_text('AUD-C anon, authenticated 는 profiles 를 DELETE, TRUNCATE, INSERT 하지 못한다',
  (select concat_ws('/',
     has_table_privilege('anon', 'public.profiles', 'delete,truncate,insert'),
     has_table_privilege('authenticated', 'public.profiles', 'delete,truncate,insert'),
     has_table_privilege('authenticated', 'public.profiles', 'update'))),
  'f/f/t');

-- ---------------------------------------------------------------------
-- 2. 최고 관리자 토큰으로도 직접 쓰지 못한다
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.fx('super'), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', pg_temp.fx('super')::text, true);
grant execute on function pg_temp.expect_error(text, text, text) to authenticated;
grant execute on function pg_temp.expect_int(text, bigint, bigint) to authenticated;
grant execute on function pg_temp.fx(text) to authenticated, service_role;
grant execute on function pg_temp.expect_int(text, bigint, bigint) to service_role;
grant select on fx to service_role;
grant select on admin_tables to authenticated;
set local role authenticated;

select pg_temp.expect_int('AUD-C 최고 관리자는 관리자 표를 계속 읽는다',
  (select count(*) from public.admin_roles where id = pg_temp.fx('role')), 1);
select pg_temp.expect_error('AUD-C ' || name || ' ' || op || ' 거부', format(stmt, name), '42501')
  from admin_tables,
       (values ('insert', 'insert into public.%I default values'),
               ('update', 'update public.%I set ctid = ctid where false'),
               ('delete', 'delete from public.%I where false')) as w(op, stmt)
 where op <> 'update';
select pg_temp.expect_error('AUD-C admin_members update 거부',
  $$update public.admin_members set status = 'suspended' where false$$, '42501');
select pg_temp.expect_error('AUD-C admin_roles update 거부',
  $$update public.admin_roles set name = name where false$$, '42501');
select pg_temp.expect_error('AUD-C admin_role_permissions update 거부',
  $$update public.admin_role_permissions set level = level where false$$, '42501');
select pg_temp.expect_error('AUD-C admin_member_permissions update 거부',
  $$update public.admin_member_permissions set level = level where false$$, '42501');
select pg_temp.expect_error('AUD-C admin_resources update 거부',
  $$update public.admin_resources set label = label where false$$, '42501');
select pg_temp.expect_error('AUD-C admin_access_logs update 거부',
  $$update public.admin_access_logs set reason = reason where false$$, '42501');
select pg_temp.expect_error('AUD-C 본인 이름의 접근 기록 insert 도 거부',
  format($f$insert into public.admin_access_logs (profile_id, actor_email, action, resource_key, reason)
            values (%L, 'aud-c-super@t.local', 'download', 'members', '정산')$f$, pg_temp.fx('super')),
  '42501');

select pg_temp.expect_error('AUD-C 남의 profiles 행 delete 거부',
  format($f$delete from public.profiles where id = %L$f$, pg_temp.fx('other')), '42501');
with u as (update public.profiles set name = 'aud-c-changed' where id = pg_temp.fx('other') returning 1)
select pg_temp.expect_int('AUD-C 남의 profiles 행 update 는 0행', (select count(*) from u), 0);
with u as (update public.profiles set address = 'x' where id = pg_temp.fx('super') returning 1)
select pg_temp.expect_int('AUD-C 본인 내 정보 저장은 그대로 1행', (select count(*) from u), 1);
select pg_temp.expect_error('AUD-C 본인 role 변경은 거부',
  format($f$update public.profiles set role = 'user' where id = %L$f$, pg_temp.fx('super')), '42501');
reset role;

-- ---------------------------------------------------------------------
-- 3. 서버 키와 DEFINER 함수의 쓰기는 그대로다
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.fx('invited'), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', pg_temp.fx('invited')::text, true);
set local role authenticated;
select public.fn_activate_admin_member();
reset role;
select pg_temp.expect_text('AUD-C 초대 수락은 그대로 active, admin',
  (select m.status || ':' || p.role from public.admin_members m
     join public.profiles p on p.id = m.profile_id where m.profile_id = pg_temp.fx('invited')),
  'active:admin');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
insert into public.admin_member_permissions (profile_id, resource_key, level)
  values (pg_temp.fx('super'), 'audcMenu', 'view');
insert into public.admin_access_logs (profile_id, actor_email, action, resource_key, reason)
  values (pg_temp.fx('super'), 'aud-c-super@t.local', 'download', 'members', '정산');
delete from public.profiles where id = pg_temp.fx('other');
reset role;
select pg_temp.expect_int('AUD-C service_role 의 profiles 삭제는 그대로',
  (select count(*) from public.profiles where id = pg_temp.fx('other')), 0);

do $$ begin raise notice '=== security-admin-direct-write.spec: 전체 통과 ==='; end $$;

rollback;
