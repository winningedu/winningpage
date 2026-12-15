-- =====================================================================
-- 구 메뉴 「수강 신청 내역」 삭제 데이터 SQL (REV-01#1.10-5)
-- supabase/data/20261212100000_remove_enrollments_menu.sql
--
-- 실행: 저장소 루트에서, 마이그레이션이 전부 적용된 로컬 스택에
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/remove-enrollments-menu.spec.sql
--
-- 데이터 SQL 본문에서 begin, commit, set local app.approver_email 줄만 빼고 실행한다.
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터져 psql 이 비정상 종료한다.
-- =====================================================================
\set body `sed -e '/^begin;$/d' -e '/^commit;$/d' -e '/^set local app\.approver_email/d' supabase/data/20261212100000_remove_enrollments_menu.sql`

begin;

create function pg_temp.expect_text(t text, got text, want text) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

set local app.approver_email = 'spec-owner@t.local';

insert into public.admin_resources (key, group_title, label, sort_order)
values ('enrollments', 'spec', '수강 신청 내역', 999)
on conflict (key) do nothing;

create temp table ids on commit drop as
  select gen_random_uuid() as profile_id, gen_random_uuid() as role_id;
insert into auth.users (id, email, aud, role)
  select profile_id, 'spec-member@t.local', 'authenticated', 'authenticated' from ids;
insert into public.profiles (id, name, role, time_zone)
  select profile_id, '구성원', 'user', 'Europe/Paris' from ids
  on conflict (id) do nothing;
insert into public.admin_roles (id, name) select role_id, 'spec-enrollments' from ids;
insert into public.admin_role_permissions (role_id, resource_key, level)
  select role_id, 'enrollments', 'view' from ids;
insert into public.admin_members (profile_id, role_id, status)
  select profile_id, role_id, 'active' from ids;
insert into public.admin_member_permissions (profile_id, resource_key, level)
  select profile_id, 'enrollments', 'view' from ids;

create temp table seen on commit drop as select id from public.admin_access_logs;
create function pg_temp.new_logs() returns setof public.admin_access_logs language sql as $$
  select * from public.admin_access_logs where id not in (select id from seen)
$$;
create function pg_temp.remaining() returns text language sql as $$
  select concat_ws('/',
    (select count(*) from public.admin_resources where key = 'enrollments'),
    (select count(*) from public.admin_role_permissions where resource_key = 'enrollments'),
    (select count(*) from public.admin_member_permissions where resource_key = 'enrollments'))
$$;

select pg_temp.expect_text('실행 전에 메뉴, 역할 권한, 구성원 권한이 있다 (REV-01#1.10-5)', pg_temp.remaining(), '1/1/1');

:body

select pg_temp.expect_text('메뉴와 권한 행을 지운다 (REV-01#1.10-5)', pg_temp.remaining(), '0/0/0');
select pg_temp.expect_text('접근 기록은 1행이다 (REV-01#1.10-5)',
  (select count(*)::text from pg_temp.new_logs()), '1');
select pg_temp.expect_text('기록의 action, resource_key, 실행자 (REV-01#1.10-5)',
  (select concat_ws('/', actor_kind, actor_email, action, resource_key) from pg_temp.new_logs()),
  'hq/spec-owner@t.local/settings_change/adminRoles');
select pg_temp.expect_text('기록의 reason 은 파일 이름으로 시작한다 (REV-01#1.10-5)',
  (select starts_with(reason, '20261212100000_remove_enrollments_menu.sql')::text from pg_temp.new_logs()), 'true');
select pg_temp.expect_text('meta.before 에 지운 행이 남는다 (REV-01#1.10-5)',
  (select concat_ws('/',
    meta #>> '{before,resource,key}',
    jsonb_array_length(meta #> '{before,role_permissions}'),
    meta #>> '{before,role_permissions,0,role_id}' = (select role_id::text from ids),
    jsonb_array_length(meta #> '{before,member_permissions}'),
    meta #>> '{before,member_permissions,0,profile_id}' = (select profile_id::text from ids))
   from pg_temp.new_logs()), 'enrollments/1/t/1/t');
select pg_temp.expect_text('meta.menu (REV-01#1.10-5)',
  (select concat_ws('/', meta #>> '{menu,key}', meta #>> '{menu,label}') from pg_temp.new_logs()),
  'enrollments/수강 신청 내역');

:body

select pg_temp.expect_text('다시 실행하면 바뀌는 것이 없다 (REV-01#1.10-5)', pg_temp.remaining(), '0/0/0');
select pg_temp.expect_text('다시 실행해도 접근 기록은 늘지 않는다 (REV-01#1.10-5)',
  (select count(*)::text from pg_temp.new_logs()), '1');

rollback;
