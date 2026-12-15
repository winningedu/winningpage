-- =====================================================================
-- B2B 기반 12: 보관 기간 정리 함수 SQL 스펙 (T23)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/b2b-retention-purge.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지
-- 않는다. 단언 실패는 예외로 터져 psql 이 비정상 종료(ON_ERROR_STOP)한다.
-- =====================================================================
begin;



create function pg_temp.expect_ok(t text, p_sql text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise notice '[PASS] % 성공', t;
end $$;

-- 주어진 SQL 이 want 로 지정한 SQLSTATE 로 실패하는지 단언한다.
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

create function pg_temp.expect_text(t text, got text, want text) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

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

create function pg_temp.mk_user(p_email text) returns uuid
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
  values (v_id, p_email, 'user', p_email, 'Asia/Seoul')
  on conflict (id) do nothing;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid);
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values ('RPAAAAAA', 't23-a', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into fx select 'ta', id from public.tenants where code = 'RPAAAAAA';
insert into fx values
  ('old', pg_temp.mk_user('t23-old@t.local')),       -- 3년 전 졸업
  ('edge_out', pg_temp.mk_user('t23-eo@t.local')),   -- 2년 하루 전 졸업
  ('edge_in', pg_temp.mk_user('t23-ei@t.local')),    -- 2년 하루 안 됨
  ('recent', pg_temp.mk_user('t23-rc@t.local')),     -- 1년 전 졸업
  ('back', pg_temp.mk_user('t23-bk@t.local')),       -- 옛 졸업 기록이 있지만 지금 재학 중
  ('active', pg_temp.mk_user('t23-ac@t.local'));
create function pg_temp.fx(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

create function pg_temp.enr(p_student text, p_year integer, p_graduated interval) returns void
language sql as $$
  insert into public.student_enrollments (tenant_id, student_id, school_year, status, graduated_at)
  values (pg_temp.fx('ta'), pg_temp.fx(p_student), p_year,
    case when p_graduated is null then 'active' else 'graduated' end,
    case when p_graduated is null then null else now() - p_graduated end)
$$;
create function pg_temp.chg(p_student text, p_year integer) returns void
language sql as $$
  insert into public.enrollment_changes (tenant_id, student_id, school_year, kind, status)
  values (pg_temp.fx('ta'), pg_temp.fx(p_student), p_year, 'rollover', 'applied')
$$;

select pg_temp.enr('old', 2022, interval '3 years');
select pg_temp.enr('old', 2021, interval '4 years');
select pg_temp.chg('old', 2022);
select pg_temp.enr('edge_out', 2023, interval '2 years 1 day');
select pg_temp.chg('edge_out', 2023);
select pg_temp.enr('edge_in', 2023, interval '1 year 364 days');
select pg_temp.chg('edge_in', 2023);
select pg_temp.enr('recent', 2025, interval '1 year');
select pg_temp.chg('recent', 2025);
select pg_temp.enr('back', 2020, interval '5 years');
select pg_temp.enr('back', 2026, null);
select pg_temp.chg('back', 2020);
select pg_temp.enr('active', 2026, null);
select pg_temp.chg('active', 2026);

create function pg_temp.log(p_action text, p_age interval) returns void
language sql as $$
  insert into public.admin_access_logs (actor_login_id, actor_kind, action, resource_key, tenant_id, created_at, target_id)
  values ('t23-spec', 'teacher', p_action, 't23.spec', pg_temp.fx('ta'), now() - p_age,
    pg_temp.fx('ta'))
$$;
select pg_temp.log('view', interval '3 years');
select pg_temp.log('update', interval '25 months');
select pg_temp.log('view', interval '1 year 6 months');
select pg_temp.log('member_purge', interval '13 months');
select pg_temp.log('member_purge', interval '6 months');
select pg_temp.log('view', interval '1 day');
-- 본사 행(actor_kind 없음)은 이 함수의 대상이 아니다. 3년 지나도 남는다.
insert into public.admin_access_logs (actor_email, action, resource_key, reason, created_at)
  values ('t23-hq@t.local', 'download', 't23.hq', 't23 legacy hq', now() - interval '3 years');

-- 권한 변경 내역은 3년 보관한다(감사 설계 v9 F). 같은 행을 25개월(남음)과 37개월(지워짐) 두 벌 넣는다.
create temp table keep3y (resource_key text, action text);
insert into keep3y values
  ('adminRoles', 'create'), ('adminRoles', 'update'), ('adminRoles', 'delete'), ('adminRoles', 'settings_change'),
  ('adminMembers', 'create'), ('adminMembers', 'update'), ('adminMembers', 'settings_change'),
  ('console.teachers', 'account_issue'), ('console.teachers', 'account_reissue'),
  ('console.teachers', 'account_status'), ('console.teachers', 'account_delete'),
  ('console.teachers', 'teacher_import'), ('console.teachers', 'update'),
  ('console.teacher_assignments', 'update'),
  ('schoolYear', 'update');
-- 위 조건에 없는 열람 행은 지금처럼 2년이다.
create temp table keep2y (resource_key text, action text);
insert into keep2y values
  ('adminRoles', 'view'), ('adminMembers', 'view'), ('console.teachers', 'view'),
  ('console.teacher_assignments', 'view'), ('schoolYear', 'view');
insert into public.admin_access_logs (actor_login_id, actor_kind, action, resource_key, created_at)
  select 't23-keep', 'hq', k.action, k.resource_key, now() - a.age
    from (select * from keep3y union all select * from keep2y) k
   cross join (values (interval '25 months'), (interval '37 months')) a (age);

-- 로그인 기록(profile_login_slots): slot_start 가 지금보다 2년 넘게 앞선 행만 지운다. 순간 기준이라 시간대가 없다.
insert into public.profile_login_slots (profile_id, slot_start) values
  (pg_temp.fx('active'), now() - interval '3 years'),
  (pg_temp.fx('active'), now() - interval '2 years 1 hour'),
  (pg_temp.fx('active'), now() - interval '2 years' + interval '1 hour'),
  (pg_temp.fx('active'), now());

-- 기관마다 따로(결정 64): 한 기관의 졸업이 2년 지났어도 다른 기관의 학적, 이력, 특이학생, 상담 상태는 지우지 않는다.
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values ('RPBBBBBB', 't23-b', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into fx select 'tb', id from public.tenants where code = 'RPBBBBBB';
insert into fx values
  ('sp_grad', pg_temp.mk_user('t23-spg@t.local')),   -- A 3년 전 졸업, B 한 달 전 졸업
  ('sp_act', pg_temp.mk_user('t23-spa@t.local'));    -- A 3년 전 졸업, B 재학 중
create function pg_temp.split_rows(p_student text, p_tenant text) returns void
language plpgsql as $$
begin
  insert into public.enrollment_changes (tenant_id, student_id, school_year, kind, status)
  values (pg_temp.fx(p_tenant), pg_temp.fx(p_student), 2026, 'rollover', 'applied');
  insert into public.student_flags (tenant_id, student_id) values (pg_temp.fx(p_tenant), pg_temp.fx(p_student));
  insert into public.counsel_statuses (tenant_id, student_id, school_year, status)
  values (pg_temp.fx(p_tenant), pg_temp.fx(p_student), 2026, 'done');
end $$;
select pg_temp.enr('sp_grad', 2022, interval '3 years');
select pg_temp.enr('sp_act', 2022, interval '3 years');
insert into public.student_enrollments (tenant_id, student_id, school_year, status, graduated_at) values
  (pg_temp.fx('tb'), pg_temp.fx('sp_grad'), 2026, 'graduated', now() - interval '1 month');
insert into public.student_enrollments (tenant_id, student_id, school_year, status) values
  (pg_temp.fx('tb'), pg_temp.fx('sp_act'), 2026, 'active');
select pg_temp.split_rows('sp_grad', 'ta');
select pg_temp.split_rows('sp_grad', 'tb');
select pg_temp.split_rows('sp_act', 'ta');
select pg_temp.split_rows('sp_act', 'tb');

create temp table purge_result as select * from public.fn_purge_b2b_retention();

create function pg_temp.enr_n(p_student text) returns bigint language sql as $$
  select count(*) from public.student_enrollments where student_id = pg_temp.fx(p_student)
$$;
create function pg_temp.chg_n(p_student text) returns bigint language sql as $$
  select count(*) from public.enrollment_changes where student_id = pg_temp.fx(p_student)
$$;
create function pg_temp.logs_n(p_action text, p_age_min interval, p_age_max interval) returns bigint
language sql as $$
  select count(*) from public.admin_access_logs
   where actor_login_id = 't23-spec' and action = p_action
     and created_at <= now() - p_age_min and created_at > now() - p_age_max
$$;

-- 졸업 2년이 지난 학생: 학적 이력과 학적이 모두 사라진다(모든 학년도).
select pg_temp.expect_int('3년 전 졸업생 학적', pg_temp.enr_n('old'), 0);
select pg_temp.expect_int('3년 전 졸업생 이력', pg_temp.chg_n('old'), 0);
select pg_temp.expect_int('2년 하루 지난 졸업생 학적', pg_temp.enr_n('edge_out'), 0);
select pg_temp.expect_int('2년 하루 지난 졸업생 이력', pg_temp.chg_n('edge_out'), 0);
-- 2년이 안 됐거나 재학 중이면 남는다.
select pg_temp.expect_int('2년 안 된 졸업생 학적', pg_temp.enr_n('edge_in'), 1);
select pg_temp.expect_int('2년 안 된 졸업생 이력', pg_temp.chg_n('edge_in'), 1);
select pg_temp.expect_int('1년 전 졸업생 학적', pg_temp.enr_n('recent'), 1);
select pg_temp.expect_int('1년 전 졸업생 이력', pg_temp.chg_n('recent'), 1);
select pg_temp.expect_int('옛 졸업 기록이 있어도 재학 중이면 학적 보존', pg_temp.enr_n('back'), 2);
select pg_temp.expect_int('옛 졸업 기록이 있어도 재학 중이면 이력 보존', pg_temp.chg_n('back'), 1);
select pg_temp.expect_int('재학생 학적', pg_temp.enr_n('active'), 1);
select pg_temp.expect_int('재학생 이력', pg_temp.chg_n('active'), 1);

-- 기관별 판정: 졸업 2년이 지난 기관의 행만 지우고 다른 기관의 행은 남긴다.
create function pg_temp.tenant_rows(p_student text, p_tenant text) returns text language sql as $$
  select (select count(*) from public.student_enrollments where student_id = pg_temp.fx(p_student) and tenant_id = pg_temp.fx(p_tenant))
    || '/' || (select count(*) from public.enrollment_changes where student_id = pg_temp.fx(p_student) and tenant_id = pg_temp.fx(p_tenant))
    || '/' || (select count(*) from public.student_flags where student_id = pg_temp.fx(p_student) and tenant_id = pg_temp.fx(p_tenant))
    || '/' || (select count(*) from public.counsel_statuses where student_id = pg_temp.fx(p_student) and tenant_id = pg_temp.fx(p_tenant))
$$;
select pg_temp.expect_text('A 3년 전 졸업, B 한 달 전 졸업: A 행은 삭제', pg_temp.tenant_rows('sp_grad', 'ta'), '0/0/0/0');
select pg_temp.expect_text('A 3년 전 졸업, B 한 달 전 졸업: B 학적, 이력, 특이학생, 상담 상태 보존', pg_temp.tenant_rows('sp_grad', 'tb'), '1/1/1/1');
select pg_temp.expect_text('A 3년 전 졸업, B 재학 중: A 행은 삭제', pg_temp.tenant_rows('sp_act', 'ta'), '0/0/0/0');
select pg_temp.expect_text('A 3년 전 졸업, B 재학 중: B 학적, 이력, 특이학생, 상담 상태 보존', pg_temp.tenant_rows('sp_act', 'tb'), '1/1/1/1');

-- 접근 로그: 2년이 지난 일반 행, 1년이 지난 member_purge 행만 사라진다.
select pg_temp.expect_int('3년 된 view 삭제', pg_temp.logs_n('view', interval '2 years 1 day', interval '100 years'), 0);
select pg_temp.expect_int('25개월 된 update 삭제', pg_temp.logs_n('update', interval '0', interval '100 years'), 0);
select pg_temp.expect_int('1년 6개월 된 view 보존', pg_temp.logs_n('view', interval '1 year', interval '2 years'), 1);
select pg_temp.expect_int('최근 view 보존', pg_temp.logs_n('view', interval '0', interval '2 days'), 1);
select pg_temp.expect_int('13개월 된 member_purge 삭제', pg_temp.logs_n('member_purge', interval '1 year', interval '100 years'), 0);
select pg_temp.expect_int('6개월 된 member_purge 보존', pg_temp.logs_n('member_purge', interval '0', interval '1 year'), 1);

select pg_temp.expect_int('옛 본사 행은 3년이 지나도 보존',
  (select count(*) from public.admin_access_logs where resource_key = 't23.hq' and actor_kind is null), 1);

create function pg_temp.keep_n(p_key text, p_action text, p_old boolean) returns bigint
language sql as $$
  select count(*) from public.admin_access_logs
   where actor_login_id = 't23-keep' and resource_key = p_key and action = p_action
     and (created_at < now() - interval '3 years') = p_old
$$;
select pg_temp.expect_int(resource_key || ' ' || action || ' 25개월 보존',
  pg_temp.keep_n(resource_key, action, false), 1) from keep3y;
select pg_temp.expect_int(resource_key || ' ' || action || ' 37개월 삭제',
  pg_temp.keep_n(resource_key, action, true), 0) from keep3y;
select pg_temp.expect_int(resource_key || ' ' || action || ' 25개월 삭제',
  pg_temp.keep_n(resource_key, action, false), 0) from keep2y;

select pg_temp.expect_int('2년보다 오래된 로그인 칸 삭제',
  (select count(*) from public.profile_login_slots where profile_id = pg_temp.fx('active')
     and slot_start < now() - interval '2 years'), 0);
select pg_temp.expect_int('2년이 안 된 로그인 칸과 지금 칸은 보존',
  (select count(*) from public.profile_login_slots where profile_id = pg_temp.fx('active')), 2);

-- 옛 KST 로그인 기록 테이블은 지워졌다. 반환 건수 login_days_deleted 는 로그인 칸에서 지운 수다(아래 반환 건수).
select pg_temp.expect_bool('profile_login_days 테이블이 없다',
  to_regclass('public.profile_login_days') is null, true);

-- 반환 건수는 지운 행 수 이상이다(로컬 DB 에 다른 행이 있을 수 있다).
select pg_temp.expect_bool('반환 건수',
  (select enrollments_deleted >= 3 and enrollment_changes_deleted >= 2 and access_logs_deleted >= 3
      and login_days_deleted >= 2 from purge_result), true);

-- 다시 불러도 같다(지울 것이 없다).
select pg_temp.expect_int('재실행은 아무것도 지우지 않는다',
  (select enrollments_deleted + enrollment_changes_deleted + access_logs_deleted + login_days_deleted
     from public.fn_purge_b2b_retention()), 0);

-- ---------------------------------------------------------------------
-- fn_anonymize_expired_b2b_members: 계약 종료 + 유예 뒤 학생 개인정보 익명화 (사 #162, #176, 사 결정 r16)
-- ---------------------------------------------------------------------
-- 로컬 DB 에 공통 유예 일수가 이미 있어도 "유예 설정이 없는 기관" 사례가 서도록 먼저 지운다(끝의 ROLLBACK 이 되돌린다).
delete from public.app_settings where key = 'contract_grace_days';

create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Seoul')::date $$;

create function pg_temp.mk_tenant(p_k text, p_code text, p_end date, p_grace date) returns void
language plpgsql as $$
begin
  insert into public.tenants (code, name, region, org_type, tier, contract_start_date, contract_end_date, grace_ends_on, time_zone, school_year)
  values (p_code, 't23-' || p_k, '서울', '학교', 'B',
    case when p_end is null then null else p_end - 200 end, p_end, p_grace, 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
  insert into fx select 'ten_' || p_k, id from public.tenants where code = p_code;
end $$;

-- 학생 하나: 이름, 연락처, 생년월일 등 개인정보를 채워 둔다.
create function pg_temp.mk_member(p_k text, p_tenant text, p_type text, p_n int) returns void
language plpgsql as $$
declare
  v_id uuid := pg_temp.mk_user('t23-m-' || p_k || '@t.local');
begin
  insert into fx values ('m_' || p_k, v_id);
  update public.profiles set
    name = '홍길동' || p_k, phone = '0107000000' || p_n, username = 't23user' || p_k,
    birth_date = date '2010-01-01', gender = '남', landline = '021234567' || p_n,
    address = '서울시', address_detail = '101호', memo = '메모', guardian_phone = '0108000000' || p_n,
    member_type = p_type, tenant_id = pg_temp.fx('ten_' || p_tenant), is_active = true
   where id = v_id;
end $$;

select pg_temp.mk_tenant('ended', 'RPEEEEEE', pg_temp.today() - 40, pg_temp.today() - 10);   -- 유예 종료일이 지남
select pg_temp.mk_tenant('ingrace', 'RPGGGGGG', pg_temp.today() - 10, null);                  -- 유예 안(공통 일수 쓸 때)
select pg_temp.mk_tenant('explicit', 'RPXXXXXX', pg_temp.today() - 100, pg_temp.today() + 5); -- 기관별 유예 종료일이 미래
select pg_temp.mk_tenant('nograce', 'RPNNNNNN', pg_temp.today() - 100, null);                 -- 유예 설정이 어디에도 없음
select pg_temp.mk_tenant('nocontract', 'RPCCCCCC', null, null);                               -- 계약 칸이 비어 있음(위닝 기관)

select pg_temp.mk_member('s1', 'ended', 'student', 1);
select pg_temp.mk_member('s2paid', 'ended', 'student', 2);
select pg_temp.mk_member('s3old', 'ended', 'student', 3);
select pg_temp.mk_member('t1', 'ended', 'teacher', 4);
select pg_temp.mk_member('p1', 'ended', 'parent', 5);
select pg_temp.mk_member('g1', 'ingrace', 'student', 6);
select pg_temp.mk_member('e1', 'explicit', 'student', 7);
select pg_temp.mk_member('n1', 'nograce', 'student', 8);
select pg_temp.mk_member('c1', 'nocontract', 'student', 9);

-- 유료 전환: 지금 유효한 개인 유료 이용권이 있으면 보호한다. 만료됐거나 무료인 이용권은 보호하지 않는다.
insert into public.programs (program_key, name) values ('t23_prog', 't23') on conflict (program_key) do nothing;
insert into public.program_access_grants (profile_id, program_key, granted_by, granted_by_actor, granted_sessions, paid_amount, starts_at, expires_at, granted_months)
select pg_temp.fx('m_s2paid'), 't23_prog', 'qa', null, 5, 10000, now() - interval '10 days', null, null;
insert into public.program_access_grants (profile_id, program_key, granted_by, granted_by_actor, granted_sessions, paid_amount, starts_at, expires_at, granted_months)
select pg_temp.fx('m_s3old'), 't23_prog', 'qa', null, 5, 10000, now() - interval '100 days', now() - interval '50 days', 1;

-- 본사는 기관 하나와 학생 목록을 반드시 준다. 기관마다 따로 부르고, 목록에는 교사와 학부모도 일부러 넣어 본다.
create temp table anon_result as
  select * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_ended'), pg_temp.fx('m_t1'), 'hq@example.com',
    array[pg_temp.fx('m_s1'), pg_temp.fx('m_s2paid'), pg_temp.fx('m_s3old'), pg_temp.fx('m_t1'), pg_temp.fx('m_p1')]);
create temp table anon_other as
  select 'ingrace' as k, * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_ingrace'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_g1')])
  union all select 'explicit', * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_explicit'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_e1')])
  union all select 'nograce', * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_nograce'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_n1')])
  union all select 'nocontract', * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_nocontract'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_c1')]);

create function pg_temp.pname(p_k text) returns text language sql as $$ select name from public.profiles where id = pg_temp.fx('m_' || p_k) $$;
create function pg_temp.banned(p_k text) returns boolean language sql as $$
  select coalesce(banned_until > now() + interval '10 years', false) from auth.users where id = pg_temp.fx('m_' || p_k) $$;

select pg_temp.expect_text('종료+유예 지난 기관의 학생 이름은 삭제된 학생', pg_temp.pname('s1'), '삭제된 학생');
select pg_temp.expect_bool('학생 연락처와 개인정보가 비워진다',
  (select phone is null and email is null and username is null and birth_date is null and gender is null
      and landline is null and address is null and address_detail is null and memo is null
      and guardian_phone is null and not is_active
     from public.profiles where id = pg_temp.fx('m_s1')), true);
select pg_temp.expect_bool('학생 Auth 계정은 정지된다', pg_temp.banned('s1'), true);
select pg_temp.expect_bool('유효한 개인 유료 이용권이 있는 학생은 보호된다',
  pg_temp.pname('s2paid') = '홍길동s2paid' and not pg_temp.banned('s2paid'), true);
select pg_temp.expect_text('만료된 이용권만 있는 학생은 익명화된다', pg_temp.pname('s3old'), '삭제된 학생');
select pg_temp.expect_text('교사 계정은 그대로 둔다', pg_temp.pname('t1'), '홍길동t1');
select pg_temp.expect_text('학부모 계정은 그대로 둔다', pg_temp.pname('p1'), '홍길동p1');
select pg_temp.expect_text('유예 종료일이 지나기 전 기관은 그대로 둔다(공통 일수 없음)', pg_temp.pname('g1'), '홍길동g1');
select pg_temp.expect_text('기관별 유예 종료일이 미래면 그대로 둔다', pg_temp.pname('e1'), '홍길동e1');
select pg_temp.expect_text('유예 설정이 없으면 지우지 않는다', pg_temp.pname('n1'), '홍길동n1');
select pg_temp.expect_text('계약 칸이 비어 있는 기관(위닝)은 건드리지 않는다', pg_temp.pname('c1'), '홍길동c1');
select pg_temp.expect_bool('반환: 처리 기관 1, 익명화 2, 보호 1',
  (select tenants_processed = 1 and members_anonymized = 2 and members_protected = 1 from anon_result), true);

-- 삭제 로그: 실행 일시, 실행자, 기관, 계약 종료일, 삭제 건수, 제외 건수, 회원번호 목록. 이름과 연락처는 없다.
select pg_temp.expect_int('member_purge 로그는 기관당 한 줄',
  (select count(*) from public.admin_access_logs where action = 'member_purge' and tenant_id = pg_temp.fx('ten_ended')), 1);
select pg_temp.expect_bool('로그에 건수, 계약 종료일, 회원번호 목록이 있다',
  (select l.row_count = 2
      and l.actor_kind = 'hq' and l.profile_id = pg_temp.fx('m_t1')
      and (l.meta ->> 'contract_end_date')::date = pg_temp.today() - 40
      and (l.meta ->> 'deleted_count')::int = 2
      and (l.meta ->> 'excluded_count')::int = 1
      and l.meta -> 'member_ids' @> to_jsonb(pg_temp.fx('m_s1')::text)
      and l.meta -> 'member_ids' @> to_jsonb(pg_temp.fx('m_s3old')::text)
      and not (l.meta -> 'member_ids' @> to_jsonb(pg_temp.fx('m_s2paid')::text))
     from public.admin_access_logs l where l.action = 'member_purge' and l.tenant_id = pg_temp.fx('ten_ended')), true);
select pg_temp.expect_bool('로그에 이름과 전화번호가 남지 않는다',
  (select l.meta::text !~ '홍길동|0107' from public.admin_access_logs l
    where l.action = 'member_purge' and l.tenant_id = pg_temp.fx('ten_ended')), true);

select pg_temp.expect_int('재실행은 아무것도 바꾸지 않는다',
  (select members_anonymized from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_ended'), pg_temp.fx('m_t1'), 'hq@example.com',
    array[pg_temp.fx('m_s1'), pg_temp.fx('m_s2paid'), pg_temp.fx('m_s3old')])), 0);
-- 유예가 지난 기관이면 지운 학생이 0명이어도 실행 기록은 남긴다(누가 언제 눌렀는지).
select pg_temp.expect_int('재실행도 로그를 한 줄 더한다',
  (select count(*) from public.admin_access_logs where action = 'member_purge' and tenant_id = pg_temp.fx('ten_ended')), 2);
select pg_temp.expect_bool('지운 학생이 0명인 실행의 로그는 삭제 0, 제외 1(보호), 직접 제외 0, 회원번호 없음이다',
  (select l.row_count = 0 and (l.meta ->> 'deleted_count')::int = 0 and (l.meta ->> 'excluded_count')::int = 1
      and (l.meta ->> 'skipped_count')::int = 0 and l.meta -> 'member_ids' = '[]'::jsonb
      and l.profile_id = pg_temp.fx('m_t1')
     from public.admin_access_logs l
    where l.action = 'member_purge' and l.tenant_id = pg_temp.fx('ten_ended') and l.row_count = 0), true);

-- 공통 유예 일수(app_settings.contract_grace_days = 30)를 두면 종료일 + 30일이 지난 기관이 대상이 된다.
insert into public.app_settings (key, value) values ('contract_grace_days', '30'::jsonb)
  on conflict (key) do update set value = '30'::jsonb;
select pg_temp.expect_int('공통 일수 30: 종료 100일 뒤 기관이 처리된다',
  (select members_anonymized from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_nograce'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_n1')])), 1);
select pg_temp.expect_bool('공통 일수 30: 유예 안 기관과 기관별 유예가 미래인 기관은 not_yet',
  (select bool_and(not_yet and members_anonymized = 0) from (
     select * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_ingrace'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_g1')])
     union all select * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_explicit'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_e1')])) x), true);
select pg_temp.expect_text('공통 일수로 처리된 기관의 학생', pg_temp.pname('n1'), '삭제된 학생');
select pg_temp.expect_text('종료 10일 뒤(유예 30일 안) 기관은 여전히 그대로', pg_temp.pname('g1'), '홍길동g1');
select pg_temp.expect_text('기관별 유예 종료일이 공통 일수보다 우선한다', pg_temp.pname('e1'), '홍길동e1');
delete from public.app_settings where key = 'contract_grace_days';

-- 본사 수동 실행: 기관 하나만, 유예가 끝난 경우에만, 실행자는 본사 관리자다(사 #162, #176).
select pg_temp.mk_tenant('manA', 'RPMMAAAA', pg_temp.today() - 50, pg_temp.today() - 5);   -- 유예 지남
select pg_temp.mk_tenant('manB', 'RPMMBBBB', pg_temp.today() - 50, pg_temp.today() - 5);   -- 유예 지남(다른 기관)
select pg_temp.mk_tenant('manC', 'RPMMCCCC', pg_temp.today() - 10, pg_temp.today() + 20);  -- 유예 안
select pg_temp.mk_member('ma1', 'manA', 'student', 11);
select pg_temp.mk_member('mb1', 'manB', 'student', 12);
select pg_temp.mk_member('mc1', 'manC', 'student', 13);
create temp table man_not_yet as
  select * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_manC'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_mc1')]);
select pg_temp.expect_bool('유예 안 기관을 지정하면 not_yet 과 유예 종료일을 돌려주고 아무것도 지우지 않는다',
  (select not_yet and grace_end = pg_temp.today() + 20 and members_anonymized = 0 from man_not_yet), true);
select pg_temp.expect_text('유예 안 기관의 학생은 그대로', pg_temp.pname('mc1'), '홍길동mc1');
select pg_temp.expect_int('유예 안 기관은 로그도 남지 않는다',
  (select count(*) from public.admin_access_logs where action = 'member_purge' and tenant_id = pg_temp.fx('ten_manC')), 0);

create temp table man_ok as
  select * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_manA'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_ma1')]);
select pg_temp.expect_bool('지정한 기관은 처리되고 not_yet 이 아니다',
  (select not not_yet and members_anonymized = 1 and members_protected = 0 and tenants_processed = 1 from man_ok), true);
select pg_temp.expect_text('지정한 기관의 학생은 익명화된다', pg_temp.pname('ma1'), '삭제된 학생');
select pg_temp.expect_text('유예가 지났어도 지정하지 않은 다른 기관은 그대로', pg_temp.pname('mb1'), '홍길동mb1');
select pg_temp.expect_bool('로그의 실행자는 본사 관리자(프로필, 이메일)이고 시스템 아이디가 아니다',
  (select l.actor_kind = 'hq' and l.profile_id = pg_temp.fx('m_t1') and l.actor_email = 'hq@example.com'
      and l.actor_login_id is null
     from public.admin_access_logs l where l.action = 'member_purge' and l.tenant_id = pg_temp.fx('ten_manA')), true);
select pg_temp.mk_tenant('sys', 'RPMMSSSS', pg_temp.today() - 50, pg_temp.today() - 5);
select pg_temp.mk_member('sy1', 'sys', 'student', 14);
select pg_temp.expect_int('실행자를 주지 않아도 목록이 있으면 처리된다',
  (select members_anonymized from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_sys'), null, null, array[pg_temp.fx('m_sy1')])), 1);
select pg_temp.expect_bool('실행자를 주지 않은 실행은 시스템 아이디로 남는다',
  (select l.actor_login_id = 'system:b2b-retention-purge' and l.profile_id is null
     from public.admin_access_logs l where l.action = 'member_purge' and l.tenant_id = pg_temp.fx('ten_sys')), true);

-- ---------------------------------------------------------------------
-- p_targets: 본사가 미리보기에서 고른 학생만 지운다(결정 102, 5번 PR 3)
-- ---------------------------------------------------------------------
select pg_temp.mk_tenant('tg', 'RPTTGGGG', pg_temp.today() - 50, pg_temp.today() - 5);   -- 유예 지남
select pg_temp.mk_member('g_a', 'tg', 'student', 21);       -- 고른다
select pg_temp.mk_member('g_b', 'tg', 'student', 22);       -- 고르지 않는다(직접 제외)
select pg_temp.mk_member('g_paid', 'tg', 'student', 23);    -- 유료 전환(보호)
select pg_temp.mk_member('g_cprot', 'tg', 'student', 25);   -- 고른 뒤 유료 전환이 된 학생
select pg_temp.mk_member('g_teacher', 'tg', 'teacher', 26);
insert into public.program_access_grants (profile_id, program_key, granted_by, granted_by_actor, granted_sessions, paid_amount, starts_at, expires_at, granted_months)
select pg_temp.fx('m_g_paid'), 't23_prog', 'qa', null, 5, 10000, now() - interval '10 days', null, null;

-- 학적: g_a 는 올해 고1 3반 5번, 지난해 학적은 미리보기에 쓰지 않는다.
insert into public.class_groups (tenant_id, name) select pg_temp.fx('ten_tg'), 'A그룹';
insert into public.classes (tenant_id, school_year, grade, group_id, name)
select t.id, t.school_year, '고1', (select g.id from public.class_groups g where g.tenant_id = t.id), '3반'
  from public.tenants t where t.id = pg_temp.fx('ten_tg');
insert into public.student_enrollments (tenant_id, student_id, school_year, grade, class_id, number)
select t.id, pg_temp.fx('m_g_a'), t.school_year, '고1', c.id, 5
  from public.tenants t join public.classes c on c.tenant_id = t.id where t.id = pg_temp.fx('ten_tg');
insert into public.student_enrollments (tenant_id, student_id, school_year, grade)
select t.id, pg_temp.fx('m_g_b'), t.school_year, '고2' from public.tenants t where t.id = pg_temp.fx('ten_tg');
insert into public.student_enrollments (tenant_id, student_id, school_year, grade, status, graduated_at)
select t.id, pg_temp.fx('m_g_a'), t.school_year - 1, '중3', 'graduated', now() - interval '300 days'
  from public.tenants t where t.id = pg_temp.fx('ten_tg');

-- 미리보기: 실행과 같은 후보와 보호 표시. 이미 삭제된 학생과 교사는 없다.
select pg_temp.mk_member('g_gone', 'tg', 'student', 27);
update public.profiles set name = '삭제된 학생' where id = pg_temp.fx('m_g_gone');
create temp table prev as select * from public.fn_member_purge_preview(pg_temp.fx('ten_tg'));
select pg_temp.expect_int('미리보기는 삭제된 학생과 교사를 뺀 학생 4명을 돌려준다',
  (select count(*) from prev where profile_id is not null), 4);
select pg_temp.expect_bool('미리보기의 보호 표시는 유효한 개인 유료 이용권이 있는 학생만 true',
  (select bool_and(protected = (profile_id = pg_temp.fx('m_g_paid'))) from prev where profile_id is not null), true);
select pg_temp.expect_bool('미리보기는 계약 종료일과 유예 종료일을 돌려준다',
  (select bool_and(contract_end = pg_temp.today() - 50 and grace_end = pg_temp.today() - 5) from prev), true);
select pg_temp.expect_bool('미리보기의 학년, 반(그룹 포함), 번호는 올해 학적이다',
  (select grade = '고1' and class_label = 'A그룹 3반' and number = 5 from prev where profile_id = pg_temp.fx('m_g_a')), true);
select pg_temp.expect_bool('학적이 반 없이 학년만 있으면 반과 번호는 비어 있다',
  (select grade = '고2' and class_label is null and number is null from prev where profile_id = pg_temp.fx('m_g_b')), true);
-- 정렬: 학년, 반, 번호, 번호(id) 순이고 비어 있는 값은 뒤로 간다.
select pg_temp.mk_tenant('ord', 'RPTTQQQQ', pg_temp.today() - 50, pg_temp.today() - 5);
select pg_temp.mk_member('o1', 'ord', 'student', 31);   -- 고2 1반 1번
select pg_temp.mk_member('o2', 'ord', 'student', 32);   -- 고1 2반 9번
select pg_temp.mk_member('o3', 'ord', 'student', 33);   -- 고1 2반 3번
select pg_temp.mk_member('o4', 'ord', 'student', 34);   -- 고1 반 없음
select pg_temp.mk_member('o5', 'ord', 'student', 35);   -- 학적 없음
insert into public.classes (tenant_id, school_year, grade, name)
select t.id, t.school_year, g.grade, g.name from public.tenants t,
  (values ('고2', '1반'), ('고1', '2반')) as g(grade, name) where t.id = pg_temp.fx('ten_ord');
insert into public.student_enrollments (tenant_id, student_id, school_year, grade, class_id, number)
select t.id, pg_temp.fx('m_' || e.k), t.school_year, e.grade,
       (select c.id from public.classes c where c.tenant_id = t.id and c.name = e.cname), e.n
  from public.tenants t,
  (values ('o1', '고2', '1반', 1), ('o2', '고1', '2반', 9), ('o3', '고1', '2반', 3), ('o4', '고1', null, null)) as e(k, grade, cname, n)
 where t.id = pg_temp.fx('ten_ord');
select pg_temp.expect_text('미리보기는 학년, 반, 번호 순이고 반이나 학적이 없는 학생은 뒤로 간다',
  (select string_agg(u.email, ',' order by x.ord)
     from (select profile_id, row_number() over () as ord from public.fn_member_purge_preview(pg_temp.fx('ten_ord'))) x
     join public.profiles u on u.id = x.profile_id),
  't23-m-o3@t.local,t23-m-o2@t.local,t23-m-o4@t.local,t23-m-o1@t.local,t23-m-o5@t.local');
select pg_temp.expect_int('이미 삭제된 학생은 미리보기에 없다',
  (select count(*) from prev where profile_id = pg_temp.fx('m_g_gone')), 0);
select pg_temp.expect_int('교사는 미리보기에 없다',
  (select count(*) from prev where profile_id = pg_temp.fx('m_g_teacher')), 0);
select pg_temp.expect_int('계약 종료일이 없는 기관은 0행이다',
  (select count(*) from public.fn_member_purge_preview(pg_temp.fx('ten_nocontract'))), 0);
select pg_temp.mk_tenant('tempty', 'RPTTEEEE', pg_temp.today() - 50, null);
select pg_temp.expect_bool('학생이 한 명도 없는 기관은 학생 없는 한 줄로 날짜를 알려 준다',
  (select count(*) = 1 and max(profile_id::text) is null and max(contract_end) = pg_temp.today() - 50
     from public.fn_member_purge_preview(pg_temp.fx('ten_tempty'))), true);

-- 미리보기 뒤에 들어온 학생, 그리고 고른 뒤에 유료 전환이 된 학생.
select pg_temp.mk_member('g_new', 'tg', 'student', 28);
insert into public.program_access_grants (profile_id, program_key, granted_by, granted_by_actor, granted_sessions, paid_amount, starts_at, expires_at, granted_months)
select pg_temp.fx('m_g_cprot'), 't23_prog', 'qa', null, 5, 10000, now() - interval '1 day', null, null;

create temp table tgt_result as
  select * from public.fn_anonymize_expired_b2b_members(
    pg_temp.fx('ten_tg'), pg_temp.fx('m_t1'), 'hq@example.com',
    array[pg_temp.fx('m_g_a'), pg_temp.fx('m_g_paid'), pg_temp.fx('m_g_cprot'),
      pg_temp.fx('m_g_teacher'), pg_temp.fx('m_mb1')]);
select pg_temp.expect_text('고른 학생은 익명화된다', pg_temp.pname('g_a'), '삭제된 학생');
select pg_temp.expect_text('고르지 않은 학생은 그대로다', pg_temp.pname('g_b'), '홍길동g_b');
select pg_temp.expect_text('미리보기 뒤에 들어온 학생은 고르지 않았으니 그대로다', pg_temp.pname('g_new'), '홍길동g_new');
select pg_temp.expect_text('유료 전환 학생은 골랐어도 그대로다', pg_temp.pname('g_paid'), '홍길동g_paid');
select pg_temp.expect_text('고른 뒤 유료 전환이 된 학생도 실행 때 다시 보고 그대로 둔다', pg_temp.pname('g_cprot'), '홍길동g_cprot');
select pg_temp.expect_text('목록에 넣어도 같은 기관의 교사는 그대로다', pg_temp.pname('g_teacher'), '홍길동g_teacher');
select pg_temp.expect_text('목록에 넣어도 다른 기관의 학생은 그대로다', pg_temp.pname('mb1'), '홍길동mb1');
select pg_temp.expect_bool('다른 기관 학생과 교사의 Auth 계정은 정지되지 않는다',
  not pg_temp.banned('g_teacher') and not pg_temp.banned('mb1'), true);
select pg_temp.expect_bool('고른 학생 Auth 계정만 정지된다', pg_temp.banned('g_a') and not pg_temp.banned('g_b'), true);
select pg_temp.expect_bool('반환: 익명화 1, 보호 2, 직접 제외 2(g_b, g_new)',
  (select members_anonymized = 1 and members_protected = 2 and members_skipped = 2 from tgt_result), true);
select pg_temp.expect_bool('다른 실행이 잠근 학생이 없으면 처리하지 못한 학생은 0이다(교사와 다른 기관 학생은 세지 않는다)',
  (select not_processed = 0 from tgt_result)
  and (select (l.meta ->> 'not_processed')::int = 0
         from public.admin_access_logs l where l.action = 'member_purge' and l.tenant_id = pg_temp.fx('ten_tg')), true);
select pg_temp.expect_bool('로그에 직접 제외 건수와 회원번호가 남고 이름과 전화번호는 없다',
  (select (l.meta ->> 'skipped_count')::int = 2 and (l.meta ->> 'deleted_count')::int = 1
      and l.meta -> 'member_ids' = to_jsonb(array[pg_temp.fx('m_g_a')::text])
      and l.meta::text !~ '홍길동|0107'
     from public.admin_access_logs l where l.action = 'member_purge' and l.tenant_id = pg_temp.fx('ten_tg')), true);

-- p_targets 나 p_tenant 가 null 이면 실행하지 않는다(WC101). 목록이 없다고 전부 지우는 길은 없다.
select pg_temp.expect_error('p_targets 가 null 이면 WC101',
  $$select * from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_tg'), pg_temp.fx('m_t1'), 'hq@example.com')$$, 'WC101');
select pg_temp.expect_error('p_tenant 가 null 이면 WC101',
  $$select * from public.fn_anonymize_expired_b2b_members(null, pg_temp.fx('m_t1'), 'hq@example.com', '{}')$$, 'WC101');
select pg_temp.expect_text('WC101 로 거절되면 남은 후보는 그대로다', pg_temp.pname('g_b'), '홍길동g_b');

-- 빈 배열은 아무도 지우지 않는다.
select pg_temp.mk_tenant('tz', 'RPTTZZZZ', pg_temp.today() - 50, pg_temp.today() - 5);
select pg_temp.mk_member('z_a', 'tz', 'student', 29);
select pg_temp.expect_bool('빈 p_targets 는 아무도 지우지 않고 후보 전부를 직접 제외로 센다',
  (select members_anonymized = 0 and members_skipped = 1
     from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_tz'), pg_temp.fx('m_t1'), 'hq@example.com', '{}'))
  and pg_temp.pname('z_a') = '홍길동z_a', true);

-- 기관 시간대: 오늘은 기관의 time_zone 날짜다. 두 기관의 시간대가 24시간보다 더 벌어져(+14, -12) 어느 순간에도 날짜가 다르다.
-- 유예 종료일을 서쪽 기관의 오늘로 두면 동쪽 기관은 지났고(지운다) 서쪽 기관은 아직이다(not_yet). 서울 날짜로만 세면 둘이 같은 결과가 난다.
select pg_temp.mk_tenant('zeast', 'RPZEASTE', pg_temp.today() - 50, public.fn_local_date(now(), 'Etc/GMT+12'));
select pg_temp.mk_tenant('zwest', 'RPZWESTW', pg_temp.today() - 50, public.fn_local_date(now(), 'Etc/GMT+12'));
update public.tenants set time_zone = 'Pacific/Kiritimati' where id = pg_temp.fx('ten_zeast');
update public.tenants set time_zone = 'Etc/GMT+12' where id = pg_temp.fx('ten_zwest');
select pg_temp.mk_member('ze1', 'zeast', 'student', 31);
select pg_temp.mk_member('zw1', 'zwest', 'student', 32);
select pg_temp.expect_bool('동쪽 시간대 기관은 그 기관의 오늘이 유예 종료일을 넘어 익명화된다',
  (select members_anonymized = 1 and not not_yet
     from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_zeast'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_ze1')])), true);
select pg_temp.expect_bool('서쪽 시간대 기관은 그 기관의 오늘이 유예 종료일이라 아직이다',
  (select members_anonymized = 0 and not_yet
     from public.fn_anonymize_expired_b2b_members(pg_temp.fx('ten_zwest'), pg_temp.fx('m_t1'), 'hq@example.com', array[pg_temp.fx('m_zw1')]))
  and pg_temp.pname('zw1') = '홍길동zw1', true);

-- 미리보기의 local_today 는 기관 시간대의 오늘이다(실행 함수와 같다). 학생이 없는 한 줄에도 담긴다.
select pg_temp.expect_bool('미리보기 local_today 는 기관 시간대 날짜다',
  (select bool_and(local_today = public.fn_local_date(now(), 'Pacific/Kiritimati'))
     from public.fn_member_purge_preview(pg_temp.fx('ten_zeast')))
  and (select bool_and(local_today = public.fn_local_date(now(), 'Etc/GMT+12'))
     from public.fn_member_purge_preview(pg_temp.fx('ten_zwest'))), true);
select pg_temp.expect_bool('미리보기 local_today 는 학생이 없는 한 줄에도 담긴다',
  (select count(*) = 1 and bool_and(profile_id is null and local_today = public.fn_local_date(now(), 'Asia/Seoul'))
     from public.fn_member_purge_preview(pg_temp.fx('ten_tempty'))), true);

-- 3개 인자 함수는 더 이상 없다(오버로드가 모호해지지 않는다).
select pg_temp.expect_int('옛 3개 인자 시그니처는 없다',
  (select count(*) from pg_proc p where p.proname = 'fn_anonymize_expired_b2b_members' and p.pronargs = 3), 0);

-- ---------------------------------------------------------------------
-- 클라이언트 role 차단
-- ---------------------------------------------------------------------
grant execute on function pg_temp.expect_error(text, text, text) to anon, authenticated;
set local role anon;
select pg_temp.expect_error('anon 은 fn_purge_b2b_retention 실행 불가',
  $$select * from public.fn_purge_b2b_retention()$$, '42501');
reset role;
set local role authenticated;
select pg_temp.expect_error('authenticated 는 fn_purge_b2b_retention 실행 불가',
  $$select * from public.fn_purge_b2b_retention()$$, '42501');
reset role;
set local role anon;
select pg_temp.expect_error('anon 은 fn_anonymize_expired_b2b_members 실행 불가',
  $$select * from public.fn_anonymize_expired_b2b_members()$$, '42501');
reset role;
set local role authenticated;
select pg_temp.expect_error('authenticated 는 fn_anonymize_expired_b2b_members 실행 불가',
  $$select * from public.fn_anonymize_expired_b2b_members()$$, '42501');
reset role;
set local role anon;
select pg_temp.expect_error('anon 은 fn_member_purge_preview 실행 불가',
  $$select * from public.fn_member_purge_preview(null)$$, '42501');
reset role;
set local role authenticated;
select pg_temp.expect_error('authenticated 는 fn_member_purge_preview 실행 불가',
  $$select * from public.fn_member_purge_preview(null)$$, '42501');
reset role;

do $$ begin raise notice '=== b2b-retention-purge.spec: 전체 통과 ==='; end $$;

rollback;
