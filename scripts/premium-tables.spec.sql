-- =====================================================================
-- 프리미엄 1차 표와 칸 (U2, plan.md 3.1)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/premium-tables.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터진다.
-- =====================================================================
begin;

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
      raise exception '[FAIL] %: sqlstate % (%), want %', t, v_state, sqlerrm, want;
    end if;
    raise notice '[PASS] % = %', t, want;
    return;
  end;
  raise exception '[FAIL] %: 예외가 나지 않았다, want %', t, want;
end $$;

create function pg_temp.expect(t text, got anyelement, want anyelement) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, coalesce(want::text, 'null');
end $$;

create function pg_temp.mk_user(p_email text, p_type text default 'student') returns uuid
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
  insert into public.profiles (id, name, role, email, time_zone, member_type)
  values (v_id, p_email, 'user', p_email, 'Asia/Kathmandu', p_type)
  on conflict (id) do update set member_type = excluded.member_type, name = excluded.name;
  return v_id;
end $$;

grant execute on function pg_temp.expect_error(text, text, text) to anon, authenticated, service_role;

create temp table fx (k text primary key, v uuid);
grant select on fx to anon, authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values ('PTAAAAAA', 'premium-tables', '서울', '학원', 'B', 'Asia/Kathmandu', 2026);
insert into fx select 'tenant', id from public.tenants where code = 'PTAAAAAA';
insert into fx values ('student', pg_temp.mk_user('pt-student@test.local')),
  ('parent', pg_temp.mk_user('pt-parent@test.local', 'parent')),
  ('staff', pg_temp.mk_user('pt-staff@test.local', 'teacher'));

-- 기존 기관은 일반이고, 정해진 종류만 담는다(칸은 비울 수 없다).
select pg_temp.expect('tenants.product_kind 기본값', (select product_kind from public.tenants where id = pg_temp.id('tenant')), '일반');
select pg_temp.expect_error('product_kind 허용값', $q$update public.tenants set product_kind = 'VIP' where id = pg_temp.id('tenant')$q$, '23514');
select pg_temp.expect_error('product_kind 빈 값', $q$update public.tenants set product_kind = null where id = pg_temp.id('tenant')$q$, '23502');

-- 지정 기록: 학생 한 명에 열린 지정 하나.
insert into public.premium_designations (student_id, tenant_id, start_date, end_date, time_zone, phone, birth_date, contract_parent_id)
values (pg_temp.id('student'), pg_temp.id('tenant'), '2026-03-01', '2026-03-31', 'Asia/Kathmandu', '01012345678', '2010-01-01', pg_temp.id('parent'));
insert into fx select 'designation', id from public.premium_designations where student_id = pg_temp.id('student');
select pg_temp.expect('선택 동의 기본값', (select parent_share_consent from public.premium_designations where id = pg_temp.id('designation')), false);
select pg_temp.expect('14세 미만 서면 동의 기본값', (select under14_consent from public.premium_designations where id = pg_temp.id('designation')), false);
select pg_temp.expect('version 기본값', (select version from public.premium_designations where id = pg_temp.id('designation')), 1);
select pg_temp.expect_error('열린 지정 두 개', $q$insert into public.premium_designations (student_id, tenant_id, start_date, end_date, time_zone) values (pg_temp.id('student'), pg_temp.id('tenant'), '2026-05-01', '2026-05-31', 'Asia/Kathmandu')$q$, '23505');
select pg_temp.expect_error('종료일이 시작일 앞', $q$update public.premium_designations set end_date = '2026-02-28' where id = pg_temp.id('designation')$q$, '23514');
select pg_temp.expect_error('없는 시간대', $q$update public.premium_designations set time_zone = 'Mars/Base' where id = pg_temp.id('designation')$q$, '23514');
select pg_temp.expect_error('시간대 빈 값', $q$update public.premium_designations set time_zone = null where id = pg_temp.id('designation')$q$, '23502');
-- 탈퇴가 비울 수 있어야 한다.
update public.premium_designations set phone = null, birth_date = null where id = pg_temp.id('designation');
-- 해제된 지정은 새 지정을 막지 않는다.
insert into public.premium_designations (student_id, tenant_id, start_date, end_date, time_zone, released_at)
values (pg_temp.id('student'), pg_temp.id('tenant'), '2025-01-01', '2025-01-31', 'Asia/Kathmandu', now());

insert into public.premium_entry_sessions (consultant_id, student_id, tenant_id, service, expires_at)
values (pg_temp.id('staff'), pg_temp.id('student'), pg_temp.id('tenant'), 'performance', now() + interval '8 hours');
select pg_temp.expect_error('컨설턴트의 열린 진입 둘', $q$insert into public.premium_entry_sessions (consultant_id, student_id, tenant_id, service, expires_at) values (pg_temp.id('staff'), pg_temp.id('student'), pg_temp.id('tenant'), 'selfeval', now() + interval '8 hours')$q$, '23505');
select pg_temp.expect_error('끝난 때 없는 끝난 이유', $q$update public.premium_entry_sessions set end_reason = 'x' where consultant_id = pg_temp.id('staff')$q$, '23514');

insert into public.premium_materials (kind, student_id, item, file_name, storage_path, size_bytes, format, uploaded_by)
values ('안내문', pg_temp.id('student'), '상담', 'a.pdf', 'premium/a', 10, 'pdf', pg_temp.id('staff'));
select pg_temp.expect_error('저장 경로 unique', $q$insert into public.premium_materials (kind, student_id, item, file_name, storage_path, size_bytes, format) values ('안내문', pg_temp.id('student'), '상담', 'b.pdf', 'premium/a', 10, 'pdf')$q$, '23505');
select pg_temp.expect_error('자료 종류 허용값', $q$insert into public.premium_materials (kind, student_id, item, file_name, storage_path, size_bytes, format, round_id) values ('기타', pg_temp.id('student'), '상담', 'b.pdf', 'premium/b', 10, 'pdf', gen_random_uuid())$q$, '23514');

insert into public.premium_rounds (student_id, school_year, item, round, status)
values (pg_temp.id('student'), 2026, '상담', 1, '등록');
select pg_temp.expect_error('회차 unique', $q$insert into public.premium_rounds (student_id, school_year, item, round, status) values (pg_temp.id('student'), 2026, '상담', 1, '등록')$q$, '23505');
select pg_temp.expect_error('회차 빈 값', $q$insert into public.premium_rounds (student_id, school_year, item, round, status) values (pg_temp.id('student'), 2026, '상담', null, '등록')$q$, '23502');

insert into public.premium_notifications (recipient_id, student_id, designation_id, notification_id, content, event_key)
values (pg_temp.id('parent'), pg_temp.id('student'), pg_temp.id('designation'), 'N-01', '지정', 'k1');
select pg_temp.expect_error('사건 키 unique', $q$insert into public.premium_notifications (recipient_id, student_id, designation_id, notification_id, content, event_key) values (pg_temp.id('parent'), pg_temp.id('student'), pg_temp.id('designation'), 'N-01', '지정', 'k1')$q$, '23505');
select pg_temp.expect('알림 색인', (select count(*) from pg_indexes where tablename = 'premium_notifications' and indexdef like '%(recipient_id, created_at%'), 1::bigint);

-- 상담 요청과 팝업의 새 칸.
insert into public.premium_consult_requests (name, phone, student_id, handled_by)
values ('pt', '010', pg_temp.id('student'), pg_temp.id('staff'));
insert into public.popups (title) values ('pt-popup');
select pg_temp.expect('popups.target_site 기본값', (select target_site from public.popups where title = 'pt-popup'), '본 사이트');
select pg_temp.expect('popups.target_role 기본값', (select target_role from public.popups where title = 'pt-popup'), null::text);
select pg_temp.expect_error('target_site 허용값', $q$update public.popups set target_site = '위닝' where title = 'pt-popup'$q$, '23514');
select pg_temp.expect_error('target_role 허용값', $q$update public.popups set target_role = 'x' where title = 'pt-popup'$q$, '23514');

-- 기관 종류는 브라우저 롤이 바꾸지 못한다. 단체 수정 권한만 있는 본사 계정이 프리미엄을 일반으로 풀면 소속 잠금이 꺼진다.
grant execute on function pg_temp.expect(text, anyelement, anyelement), pg_temp.id(text) to authenticated, service_role;
insert into fx values ('admin', pg_temp.mk_user('pt-admin@test.local', null)), ('admin_role', gen_random_uuid());
insert into public.admin_resources (key, group_title, label) values ('tenants', '시험', '단체') on conflict (key) do nothing;
insert into public.admin_roles (id, name) values (pg_temp.id('admin_role'), 'pt-tenants');
insert into public.admin_members (profile_id, role_id, status) values (pg_temp.id('admin'), pg_temp.id('admin_role'), 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level) values (pg_temp.id('admin'), 'tenants', 'edit');
update public.tenants set product_kind = '프리미엄' where id = pg_temp.id('tenant');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('admin'), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', pg_temp.id('admin')::text, true);
set local role authenticated;
select pg_temp.expect('본사 계정의 단체 수정 권한', public.fn_admin_can('tenants', 'edit'), true);
select pg_temp.expect_error('authenticated 프리미엄 해제', $q$update public.tenants set product_kind = '일반' where id = pg_temp.id('tenant')$q$, '42501');
update public.tenants set name = 'premium-tables-renamed', product_kind = product_kind where id = pg_temp.id('tenant');
select pg_temp.expect('authenticated 다른 칸 수정', (select name from public.tenants where id = pg_temp.id('tenant')), 'premium-tables-renamed');
select pg_temp.expect_error('소속 코드 변경은 그대로 거부', $q$update public.tenants set code = 'PTBBBBBB' where id = pg_temp.id('tenant')$q$, 'P0001');
select pg_temp.expect_error('authenticated 프리미엄 단체 만들기', $q$insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year, product_kind) values ('PTCCCCCC', 'x', '서울', '학원', 'B', 'Asia/Kathmandu', 2026, '프리미엄')$q$, '42501');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
update public.tenants set product_kind = '일반' where id = pg_temp.id('tenant');
reset role;
select pg_temp.expect('service_role 은 바꾼다', (select product_kind from public.tenants where id = pg_temp.id('tenant')), '일반');
select set_config('request.jwt.claims', '', true);
update public.tenants set product_kind = '프리미엄' where id = pg_temp.id('tenant');
select pg_temp.expect('SQL 콘솔은 바꾼다', (select product_kind from public.tenants where id = pg_temp.id('tenant')), '프리미엄');

-- 새 표와 상담 요청은 서버 전용이다: RLS, 권한, QA 관리자 쓰기 차단.
do $$
declare
  t text;
  r text;
begin
  foreach t in array array['premium_designations', 'premium_entry_sessions', 'premium_materials', 'premium_rounds', 'premium_notifications', 'premium_consult_requests'] loop
    perform pg_temp.expect(t || ' RLS', (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), true);
    perform pg_temp.expect(t || ' 정책 없음', (select count(*) from pg_policies where tablename = t), 0::bigint);
    perform pg_temp.expect(t || ' QA 차단', (select count(*) from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = 'trg_qa_admin_write_block'), 1::bigint);
    perform pg_temp.expect(t || ' service_role', has_table_privilege('service_role', 'public.' || t, 'select, insert, update, delete'), true);
    foreach r in array array['anon', 'authenticated'] loop
      perform pg_temp.expect(t || ' 권한 ' || r, has_table_privilege(r, 'public.' || t, 'select, insert, update, delete'), false);
    end loop;
  end loop;
  perform pg_temp.expect('상담 요청 id service_role', has_sequence_privilege('service_role', 'public.premium_consult_requests_id_seq', 'usage'), true);
  foreach r in array array['anon', 'authenticated'] loop
    perform pg_temp.expect('상담 요청 id 권한 ' || r, has_sequence_privilege(r, 'public.premium_consult_requests_id_seq', 'usage, select, update'), false);
  end loop;
end $$;

set local role anon;
select pg_temp.expect_error('anon 지정 읽기', 'select * from public.premium_designations', '42501');
select pg_temp.expect_error('anon 진입 읽기', 'select * from public.premium_entry_sessions', '42501');
select pg_temp.expect_error('anon 자료 읽기', 'select * from public.premium_materials', '42501');
select pg_temp.expect_error('anon 회차 읽기', 'select * from public.premium_rounds', '42501');
select pg_temp.expect_error('anon 알림 읽기', 'select * from public.premium_notifications', '42501');
set local role authenticated;
select pg_temp.expect_error('authenticated 지정 읽기', 'select * from public.premium_designations', '42501');
select pg_temp.expect_error('authenticated 진입 읽기', 'select * from public.premium_entry_sessions', '42501');
select pg_temp.expect_error('authenticated 자료 읽기', 'select * from public.premium_materials', '42501');
select pg_temp.expect_error('authenticated 회차 읽기', 'select * from public.premium_rounds', '42501');
select pg_temp.expect_error('authenticated 알림 읽기', 'select * from public.premium_notifications', '42501');
reset role;

-- 회원 삭제를 새 외래키가 막지 않는다(r3 3-7). 계약 학부모와 처리자는 비고 학생 자료는 함께 지워진다.
delete from public.profiles where id = pg_temp.id('parent');
select pg_temp.expect('학부모 삭제 뒤 계약 학부모', (select contract_parent_id from public.premium_designations where id = pg_temp.id('designation')), null::uuid);
delete from public.profiles where id = pg_temp.id('staff');
select pg_temp.expect('처리자 삭제 뒤', (select count(*) from public.premium_consult_requests where name = 'pt' and handled_by is null), 1::bigint);
delete from public.profiles where id = pg_temp.id('student');
select pg_temp.expect('학생 삭제 뒤 지정', (select count(*) from public.premium_designations where student_id = pg_temp.id('student')), 0::bigint);
select pg_temp.expect('학생 삭제 뒤 상담 요청', (select count(*) from public.premium_consult_requests where name = 'pt' and student_id is null), 1::bigint);

-- 팝업 공개 읽기: 역할을 정한 팝업은 브라우저 롤이 직접 읽지 못한다. 서버(site/popups)는 service role 이라 RLS 를 거치지 않는다.
insert into public.popups (title, is_active, target_role) values
  ('pp-all', true, null), ('pp-role', true, 'student'), ('pp-off', false, null);
insert into fx values ('pp_admin', pg_temp.mk_user('pt-pp-admin@test.local', null));
update public.profiles set role = 'admin' where id = pg_temp.id('pp_admin');
grant execute on function pg_temp.expect(text, anyelement, anyelement) to anon;
create function pg_temp.popup_titles() returns text language sql as $$
  select coalesce(string_agg(title, ',' order by title), '') from public.popups where title like 'pp-%'
$$;
grant execute on function pg_temp.popup_titles() to anon, authenticated, service_role;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
select pg_temp.expect('anon 은 역할 없는 활성 팝업만', pg_temp.popup_titles(), 'pp-all');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('student'), 'role', 'authenticated')::text, true),
  set_config('request.jwt.claim.sub', pg_temp.id('student')::text, true);
set local role authenticated;
select pg_temp.expect('로그인해도 역할 없는 활성 팝업만', pg_temp.popup_titles(), 'pp-all');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('pp_admin'), 'role', 'authenticated')::text, true),
  set_config('request.jwt.claim.sub', pg_temp.id('pp_admin')::text, true);
set local role authenticated;
select pg_temp.expect('관리자는 전부', pg_temp.popup_titles(), 'pp-all,pp-off,pp-role');
reset role;
set local role service_role;
select pg_temp.expect('service role 은 전부', pg_temp.popup_titles(), 'pp-all,pp-off,pp-role');
reset role;
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);

rollback;
