-- =====================================================================
-- 프리미엄 지정, 기간 수정, 해제와 소속 잠금 (U2)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/premium-assign.spec.sql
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

insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values
  ('PAPPPPPP', 'pa-premium', '서울', '학원', 'B', 'Asia/Kathmandu', 2026),
  ('PASSSSSS', 'pa-school', '서울', '학교', 'B', 'Asia/Kathmandu', 2026),
  ('PAAAAAAA', 'pa-academy', '서울', '학원', 'B', 'Asia/Kathmandu', 2026),
  ('PABBBBBB', 'pa-oldyear', '서울', '학원', 'B', 'Asia/Kathmandu', 2025),
  ('PAKKKKKK', 'pa-third', '서울', '학원', 'B', 'Asia/Kathmandu', 2026);
update public.tenants set product_kind = '프리미엄' where code = 'PAPPPPPP';
insert into fx select x.k, t.id from (values ('P','PAPPPPPP'),('S','PASSSSSS'),('A','PAAAAAAA'),('B','PABBBBBB'),('T','PAKKKKKK')) x(k, code)
  join public.tenants t on t.code = x.code;

-- 반: 컨설턴트 반 C1(담당 있음), C2(담당 없음), 학교 고1 1반, 학원 다학년 반(그룹 있음).
insert into public.class_groups (tenant_id, name) values (pg_temp.id('A'), 'G');
insert into fx select 'G', id from public.class_groups where tenant_id = pg_temp.id('A');
insert into public.classes (tenant_id, school_year, grade, group_id, name) values
  (pg_temp.id('P'), 2026, null, null, 'C1'),
  (pg_temp.id('P'), 2026, null, null, 'C2'),
  (pg_temp.id('S'), 2026, '고1', null, '1'),
  (pg_temp.id('A'), 2026, null, pg_temp.id('G'), 'M');
insert into fx select c.name, c.id from public.classes c where c.tenant_id = pg_temp.id('P');
insert into fx select 'S1', id from public.classes where tenant_id = pg_temp.id('S');
insert into fx select 'AM', id from public.classes where tenant_id = pg_temp.id('A');
with t as (
  insert into public.teachers (tenant_id, name, phone, role) values (pg_temp.id('P'), '컨설턴트', '01000000001', 'homeroom') returning id
)
insert into public.teacher_class_assignments (teacher_id, tenant_id, class_id)
select t.id, pg_temp.id('P'), pg_temp.id('C1') from t;

-- 학생을 만들어 기관과 반에 넣는다.
create function pg_temp.mk_student(p_k text, p_tenant text, p_grade text default '고1', p_group text default null,
                                   p_class text default null, p_number smallint default null) returns uuid
language plpgsql as $$
declare
  v uuid := pg_temp.mk_user('pa-' || lower(p_k) || '@test.local');
begin
  insert into fx values (p_k, v);
  insert into public.student_profiles (profile_id, grade) values (v, p_grade)
    on conflict (profile_id) do update set grade = excluded.grade;
  if p_tenant is not null then
    update public.profiles set tenant_id = pg_temp.id(p_tenant), school_name = '원래학교' where id = v;
    perform public.fn_enrollment_join(v, pg_temp.id(p_tenant),
      case when p_grade in ('중1','중2','중3','고1','고2','고3') then p_grade end, p_group, p_class, p_number);
  end if;
  return v;
end $$;

insert into fx values ('admin', pg_temp.mk_user('pa-admin@test.local', null)),
  ('mom', pg_temp.mk_user('pa-mom@test.local', 'parent')),
  ('dad', pg_temp.mk_user('pa-dad@test.local', 'parent')),
  ('stranger', pg_temp.mk_user('pa-stranger@test.local', 'parent'));
update public.profiles set role = 'admin' where id = pg_temp.id('admin');
insert into public.admin_members (profile_id, status) values (pg_temp.id('admin'), 'active');
-- 권한 항목은 데이터라 로컬과 CI 에는 없다.
insert into public.admin_resources (key, group_title, label) values ('members', '회원', '회원') on conflict (key) do nothing;
insert into public.admin_member_permissions (profile_id, resource_key, level) values (pg_temp.id('admin'), 'members', 'edit');

select pg_temp.mk_student('s1', 'S', '고1', null, '1', 3::smallint);
insert into public.parent_child_links (parent_id, student_id, status) values
  (pg_temp.id('mom'), pg_temp.id('s1'), 'approved'),
  (pg_temp.id('dad'), pg_temp.id('s1'), 'pending'),
  (pg_temp.id('stranger'), pg_temp.id('s1'), 'pending');

-- 오늘(지정 시간대)을 기준으로 지정한다. 45분 차 시간대를 쓴다.
create function pg_temp.today(p_tz text default 'Pacific/Chatham') returns date
language sql as $$ select public.fn_local_date(now(), p_tz) $$;

create function pg_temp.designate(p_k text, p_class text default 'C1', p_grade text default '고1', p_parent text default null,
                                  p_tenant text default 'P') returns uuid
language sql as $$
  select public.fn_premium_designate(pg_temp.id('admin'), '203.0.113.7', pg_temp.id(p_k), pg_temp.id(p_tenant), pg_temp.id(p_class),
    p_grade, pg_temp.today() - 1, pg_temp.today() + 30, 'Pacific/Chatham', '01011112222', date '2009-05-05',
    pg_temp.id(p_parent), false, true)
$$;
create function pg_temp.d(p_k text) returns public.premium_designations
language sql as $$
  select * from public.premium_designations where student_id = pg_temp.id(p_k) order by (released_at is null) desc, released_at desc limit 1
$$;
create function pg_temp.release(p_k text) returns table(restore_error text, class_needed boolean)
language sql as $$
  select * from public.fn_premium_release(pg_temp.id('admin'), '203.0.113.7', (pg_temp.d(p_k)).id, (pg_temp.d(p_k)).version)
$$;
create function pg_temp.enr(p_k text) returns public.student_enrollments
language sql as $$
  select * from public.student_enrollments where student_id = pg_temp.id(p_k) order by school_year desc limit 1
$$;
create function pg_temp.premium_rows(p_k text) returns bigint
language sql as $$
  select count(*) from public.student_enrollments where student_id = pg_temp.id(p_k) and tenant_id = pg_temp.id('P')
$$;
create function pg_temp.tenant_of(p_k text) returns uuid
language sql as $$ select tenant_id from public.profiles where id = pg_temp.id(p_k) $$;

-- =====================================================================
-- 지정 거절 (ADM-001)
-- =====================================================================
create temp table before_classes as select count(*) as n from public.classes;
create function pg_temp.call(p_tenant text, p_class text, p_grade text, p_start text, p_end text, p_tz text, p_phone text,
                             p_parent text default null) returns text
language sql as $$
  select format('select public.fn_premium_designate(%L, null, %L, %L, %L, %L, %L, %L, %L, %L, null, %L, false, false)',
    pg_temp.id('admin'), pg_temp.id('s1'), pg_temp.id(p_tenant), pg_temp.id(p_class), p_grade, p_start, p_end, p_tz, p_phone,
    pg_temp.id(p_parent))
$$;
select pg_temp.expect_error('일반 기관에는 지정 못 한다', pg_temp.call('S', 'S1', '고1', '2026-01-01', '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC191');
select pg_temp.expect_error('담당 없는 반', pg_temp.call('P', 'C2', '고1', '2026-01-01', '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC191');
select pg_temp.expect_error('다른 기관의 반', pg_temp.call('P', 'S1', '고1', '2026-01-01', '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC191');
select pg_temp.expect_error('학년 빈 값', pg_temp.call('P', 'C1', null, '2026-01-01', '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC193');
select pg_temp.expect_error('정해진 값이 아닌 학년', pg_temp.call('P', 'C1', '대학', '2026-01-01', '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC193');
select pg_temp.expect_error('시작일 빈 값', pg_temp.call('P', 'C1', '고1', null, '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC190');
select pg_temp.expect_error('종료일 빈 값', pg_temp.call('P', 'C1', '고1', '2026-01-01', null, 'Asia/Kathmandu', '01011112222'), 'WC190');
select pg_temp.expect_error('시간대 빈 값', pg_temp.call('P', 'C1', '고1', '2026-01-01', '2026-02-01', null, '01011112222'), 'WC190');
select pg_temp.expect_error('모르는 시간대', pg_temp.call('P', 'C1', '고1', '2026-01-01', '2026-02-01', 'Mars/Base', '01011112222'), 'WC190');
select pg_temp.expect_error('휴대폰 빈 값', pg_temp.call('P', 'C1', '고1', '2026-01-01', '2026-02-01', 'Asia/Kathmandu', ' '), 'WC190');
select pg_temp.expect_error('종료일이 시작일보다 앞', pg_temp.call('P', 'C1', '고1', '2026-02-02', '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC190');
select pg_temp.expect_error('승인 안 된 연결은 계약 학부모가 못 된다', pg_temp.call('P', 'C1', '고1', '2026-01-01', '2026-02-01', 'Asia/Kathmandu', '01011112222', 'stranger'), 'WC190');
update public.profiles set is_active = false where id = pg_temp.id('s1');
select pg_temp.expect_error('비활성 계정', pg_temp.call('P', 'C1', '고1', '2026-01-01', '2026-02-01', 'Asia/Kathmandu', '01011112222'), 'WC190');
update public.profiles set is_active = true where id = pg_temp.id('s1');
select pg_temp.expect('거절하면 지정 기록이 없다', (select count(*) from public.premium_designations), 0::bigint);
select pg_temp.expect('거절하면 반이 새로 생기지 않는다', (select count(*) from public.classes), (select n from before_classes));
select pg_temp.expect('거절하면 소속 그대로', pg_temp.tenant_of('s1'), pg_temp.id('S'));

-- =====================================================================
-- 지정
-- =====================================================================
select pg_temp.designate('s1', 'C1', '고1', 'mom');
select pg_temp.expect('지정 뒤 소속', pg_temp.tenant_of('s1'), pg_temp.id('P'));
select pg_temp.expect('고른 반에 들어간다', (pg_temp.enr('s1')).class_id, pg_temp.id('C1'));
select pg_temp.expect('지정 학적은 확인된 상태', (pg_temp.enr('s1')).needs_confirm, false);
select pg_temp.expect('지정 중에도 학교 이름 그대로', (select school_name from public.profiles where id = pg_temp.id('s1')), '원래학교');
select pg_temp.expect('직전 소속', (pg_temp.d('s1')).prev_tenant_id, pg_temp.id('S'));
select pg_temp.expect('직전 반', (pg_temp.d('s1')).prev_class_id, pg_temp.id('S1'));
select pg_temp.expect('직전 번호', (pg_temp.d('s1')).prev_number, 3::smallint);
select pg_temp.expect('지정 감사 로그',
  (select format('%s,%s,%s,%s', actor_kind, resource_key, tenant_id = pg_temp.id('P'), meta ->> 'ip')
     from public.admin_access_logs where action = 'premium_designate' and target_id = pg_temp.id('s1')),
  'hq,premiumDesignations,t,203.0.113.7');
select pg_temp.expect('감사 로그에 휴대폰과 생년월일이 없다',
  (select count(*) from public.admin_access_logs where resource_key = 'premiumDesignations' and (meta::text like '%01011112222%' or meta::text like '%2009-05-05%')), 0::bigint);
select pg_temp.expect_error('열린 지정이 있으면 다시 지정 못 한다', $q$select pg_temp.designate('s1')$q$, 'WC192');

-- =====================================================================
-- 소속 변경 거절 (fn_profiles_lock_tenant)
-- =====================================================================
select pg_temp.expect_error('본사 이동 거절',
  format('select public.fn_admin_move_student_tenant(%L, %L, %L, null, null, null, null)', pg_temp.id('admin'), pg_temp.id('s1'), pg_temp.id('S')), 'WC196');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('admin'), 'role', 'authenticated')::text, true);
-- 같은 학년도의 기관은 함수의 기존 학적 검사(WC100)가 먼저 거절한다.
select pg_temp.expect_error('회원 상세 소속 변경 거절',
  format('select public.fn_admin_set_profile_tenant(%L, %L)', pg_temp.id('s1'), pg_temp.id('A')), 'WC100');
select pg_temp.expect_error('회원 상세 소속 변경 거절: 학년도가 다른 기관',
  format('select public.fn_admin_set_profile_tenant(%L, %L)', pg_temp.id('s1'), pg_temp.id('B')), 'WC196');
select pg_temp.expect_error('회원 상세 소속 해제 거절',
  format('select public.fn_admin_set_profile_tenant(%L, null)', pg_temp.id('s1')), 'WC196');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('s1'), 'role', 'authenticated')::text, true);
select pg_temp.expect_error('기관 코드 입력 거절', $q$select * from public.fn_set_my_tenant('PAAAAAAA')$q$, 'WC071');
select pg_temp.expect_error('기타 기관 이동 거절', format('select * from public.fn_catch_all_join_tenant(%L, ''PAAAAAAA'', null, null, null, null)', pg_temp.id('s1')), 'WC098');
select set_config('request.jwt.claims', '', true);
select pg_temp.expect_error('어떤 길이든 update 는 거절',
  format('update public.profiles set tenant_id = %L where id = %L', pg_temp.id('A'), pg_temp.id('s1')), 'WC196');
-- 이미 있는 회원을 빈 소속으로 다시 넣는 upsert(가입 함수의 재호출)는 거절하지 않는다.
insert into public.profiles (id, name, role, time_zone, member_type, tenant_id)
values (pg_temp.id('s1'), 'again', 'user', 'Asia/Kathmandu', 'student', null)
on conflict (id) do update set name = excluded.name, tenant_id = coalesce(excluded.tenant_id, public.profiles.tenant_id);
select pg_temp.expect('빈 소속 upsert 뒤 소속', pg_temp.tenant_of('s1'), pg_temp.id('P'));

select pg_temp.mk_student('n1', 'S');
select pg_temp.expect_error('지정 없는 학생은 본사 이동으로 못 들어간다',
  format('select public.fn_admin_move_student_tenant(%L, %L, %L, null, null, null, null)', pg_temp.id('admin'), pg_temp.id('n1'), pg_temp.id('P')), 'WC197');
select pg_temp.mk_student('n2', null);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('n2'), 'role', 'authenticated')::text, true);
select pg_temp.expect_error('지정 없는 학생은 기관 코드로 못 들어간다', $q$select * from public.fn_set_my_tenant('PAPPPPPP')$q$, 'WC197');
select set_config('request.jwt.claims', '', true);
select pg_temp.expect_error('새 가입 행도 지정 없이는 못 들어간다',
  format($f$with u as (insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pa-new@test.local', 'x', now(), now()) returning id)
    insert into public.profiles (id, name, role, time_zone, member_type, tenant_id) select id, 'new', 'user', 'Asia/Kathmandu', 'student', %L from u
    on conflict (id) do update set member_type = excluded.member_type, tenant_id = excluded.tenant_id$f$, pg_temp.id('P')), 'WC197');
insert into fx values ('coach', pg_temp.mk_user('pa-coach@test.local', 'teacher'));
update public.profiles set tenant_id = pg_temp.id('P') where id = pg_temp.id('coach');
select pg_temp.expect('선생님 계정에는 적용하지 않는다', pg_temp.tenant_of('coach'), pg_temp.id('P'));

-- =====================================================================
-- 수정 (ADM-012)
-- =====================================================================
create function pg_temp.save(p_k text, p_start date default null, p_end date default null, p_tz text default null,
                             p_parent text default 'keep', p_share boolean default null, p_version int default null) returns int
language sql as $$
  select public.fn_premium_update(pg_temp.id('admin'), '203.0.113.8', d.id, coalesce(p_version, d.version),
    coalesce(p_start, d.start_date), coalesce(p_end, d.end_date), coalesce(p_tz, d.time_zone), d.phone, d.birth_date,
    case p_parent when 'keep' then d.contract_parent_id else pg_temp.id(p_parent) end, d.under14_consent,
    coalesce(p_share, d.parent_share_consent))
  from pg_temp.d(p_k) d
$$;
select pg_temp.expect('종료일 연장', pg_temp.save('s1', p_end => pg_temp.today() + 60), 2);
select pg_temp.expect('종료일 로그에 이전 값과 새 값',
  (select format('%s,%s', meta -> 'before' ->> 'end_date', meta -> 'after' ->> 'end_date') from public.admin_access_logs
    where action = 'premium_end_date' and target_id = pg_temp.id('s1')),
  format('%s,%s', pg_temp.today() + 30, pg_temp.today() + 60));
select pg_temp.expect_error('옛 version', $q$select pg_temp.save('s1', p_share => false, p_version => 1)$q$, 'WC194');
-- 승인된 학부모는 학생당 하나라 승인을 옮긴다.
create function pg_temp.approve(p_k text) returns void language sql as $$
  update public.parent_child_links set status = 'pending' where student_id = pg_temp.id('s1') and status = 'approved';
  update public.parent_child_links set status = 'approved' where student_id = pg_temp.id('s1') and parent_id = pg_temp.id(p_k);
$$;
select pg_temp.approve('dad');
select pg_temp.save('s1', p_parent => 'dad');
select pg_temp.expect('계약 학부모 로그',
  (select format('%s,%s', meta -> 'before' ->> 'contract_parent_id' = pg_temp.id('mom')::text, meta -> 'after' ->> 'contract_parent_id' = pg_temp.id('dad')::text)
     from public.admin_access_logs where action = 'premium_contract_parent' and target_id = pg_temp.id('s1')), 't,t');
select pg_temp.save('s1', p_share => false);
select pg_temp.expect('동의 로그',
  (select format('%s,%s', meta -> 'before' ->> 'parent_share_consent', meta -> 'after' ->> 'parent_share_consent')
     from public.admin_access_logs where action = 'premium_consent' and target_id = pg_temp.id('s1')), 'true,false');
select pg_temp.expect_error('승인 안 된 학부모로 바꾸기', $q$select pg_temp.save('s1', p_parent => 'stranger')$q$, 'WC190');
select pg_temp.expect_error('종료일을 어제로 줄이기', $q$select pg_temp.save('s1', p_end => pg_temp.today() - 1)$q$, 'WC195');
select pg_temp.expect_error('시작한 지정의 시작일 늦추기', $q$select pg_temp.save('s1', p_start => pg_temp.today())$q$, 'WC195');
select pg_temp.expect_error('시작한 지정의 시간대 바꾸기', $q$select pg_temp.save('s1', p_tz => 'Asia/Kathmandu')$q$, 'WC195');
select pg_temp.save('s1', p_end => pg_temp.today());
select pg_temp.expect('종료일을 오늘로 줄이기', (pg_temp.d('s1')).end_date, pg_temp.today());
-- 이미 끝난 지정: 종료일을 그대로 둔 저장은 되고, 늘릴 수 있다.
update public.premium_designations set start_date = pg_temp.today() - 10, end_date = pg_temp.today() - 5 where id = (pg_temp.d('s1')).id;
select pg_temp.save('s1', p_share => true);
select pg_temp.expect('끝난 지정도 동의를 고친다', (pg_temp.d('s1')).parent_share_consent, true);
select pg_temp.save('s1', p_end => pg_temp.today() + 30);
select pg_temp.expect('끝난 지정의 종료일 늘리기', (pg_temp.d('s1')).end_date, pg_temp.today() + 30);
-- 시작 전 지정은 시작일과 시간대를 고칠 수 있다.
select pg_temp.mk_student('s2', 'S');
select public.fn_premium_designate(pg_temp.id('admin'), null, pg_temp.id('s2'), pg_temp.id('P'), pg_temp.id('C1'), '고1',
  pg_temp.today() + 10, pg_temp.today() + 30, 'Pacific/Chatham', '01022223333', null, null, false, false);
select pg_temp.save('s2', p_start => pg_temp.today() + 12, p_tz => 'Asia/Kathmandu');
select pg_temp.expect('시작 전 지정의 시작일과 시간대', format('%s,%s', (pg_temp.d('s2')).start_date, (pg_temp.d('s2')).time_zone),
  format('%s,Asia/Kathmandu', pg_temp.today() + 12));

-- =====================================================================
-- 해제 (ADM-003)
-- =====================================================================
update public.profiles set school_name = '지정중에 고친 이름' where id = pg_temp.id('s1');
select pg_temp.expect_error('해제도 version 을 본다',
  format('select * from public.fn_premium_release(%L, null, %L, 1)', pg_temp.id('admin'), (pg_temp.d('s1')).id), 'WC194');
select pg_temp.expect('정상 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('s1')), '-,f');
select pg_temp.expect('해제 시각', (pg_temp.d('s1')).released_at is not null, true);
select pg_temp.expect('프리미엄 학적 삭제', pg_temp.premium_rows('s1'), 0::bigint);
select pg_temp.expect('직전 소속', pg_temp.tenant_of('s1'), pg_temp.id('S'));
select pg_temp.expect('반은 같은 class_id', (pg_temp.enr('s1')).class_id, pg_temp.id('S1'));
select pg_temp.expect('번호', (pg_temp.enr('s1')).number, 3::smallint);
select pg_temp.expect('학교 이름은 해제 직전 값', (select school_name from public.profiles where id = pg_temp.id('s1')), '지정중에 고친 이름');
select pg_temp.expect('해제 감사 로그', (select count(*) from public.admin_access_logs where action = 'premium_release' and target_id = pg_temp.id('s1') and actor_kind = 'hq'), 1::bigint);
select pg_temp.expect_error('해제한 지정은 다시 해제 못 한다', $q$select * from pg_temp.release('s1')$q$, 'WC195');
select pg_temp.expect_error('해제한 지정의 종료일은 못 고친다', $q$select pg_temp.save('s1', p_end => pg_temp.today() + 90)$q$, 'WC195');
select pg_temp.approve('mom');
select pg_temp.save('s1', p_parent => 'mom', p_share => false);
select pg_temp.expect('해제한 지정도 계약 학부모와 선택 동의는 고친다',
  format('%s,%s', (pg_temp.d('s1')).contract_parent_id = pg_temp.id('mom'), (pg_temp.d('s1')).parent_share_consent), 't,f');

-- 비활성(탈퇴, 익명화) 계정의 열린 지정은 고치지 못한다. 닫힌 기록의 계약 학부모와 선택 동의는 고친다.
update public.profiles set is_active = false where id in (pg_temp.id('s1'), pg_temp.id('s2'));
select pg_temp.expect_error('비활성 계정의 열린 지정 수정', $q$select pg_temp.save('s2')$q$, 'WC190');
select pg_temp.approve('dad');
select pg_temp.save('s1', p_parent => 'dad', p_share => true);
select pg_temp.expect('비활성 계정도 닫힌 기록의 계약 학부모와 선택 동의는 고친다',
  format('%s,%s', (pg_temp.d('s1')).contract_parent_id = pg_temp.id('dad'), (pg_temp.d('s1')).parent_share_consent), 't,t');
update public.profiles set is_active = true where id in (pg_temp.id('s1'), pg_temp.id('s2'));
select pg_temp.approve('mom');

-- 직전 반 그룹이 삭제되면 소속만 돌아온다.
select pg_temp.mk_student('g1', 'A', '고1', 'G', 'M', 5::smallint);
select pg_temp.designate('g1');
select pg_temp.expect('직전 다학년 반', (pg_temp.d('g1')).prev_class_id, pg_temp.id('AM'));
select pg_temp.expect('다학년 반 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('g1')), '-,f');
select pg_temp.expect('다학년 반 class_id', (pg_temp.enr('g1')).class_id, pg_temp.id('AM'));
select pg_temp.expect('학원 학생의 학교 이름', (select school_name from public.profiles where id = pg_temp.id('g1')), '원래학교');
select pg_temp.designate('g1');
update public.class_groups set deleted_at = now() where id = pg_temp.id('G');
truncate before_classes; insert into before_classes select count(*) from public.classes;
select pg_temp.expect('그룹 삭제 뒤 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('g1')), '-,t');
select pg_temp.expect('소속만 돌아온다', format('%s,%s', pg_temp.tenant_of('g1') = pg_temp.id('A'), (pg_temp.enr('g1')).class_id is null), 't,t');
select pg_temp.expect('반이 새로 생기지 않는다', (select count(*) from public.classes), (select n from before_classes));
update public.class_groups set deleted_at = null where id = pg_temp.id('G');

-- 되돌리기가 거절돼도 해제는 끝난다. 다시 지정해 고친 뒤 해제하면 처음 소속으로 간다.
create function pg_temp.failed(p_k text, p_code text, p_label text) returns void language plpgsql as $$
declare r record;
begin
  select * into r from pg_temp.release(p_k);
  perform pg_temp.expect(p_label || ' 이유', r.restore_error, p_code);
  perform pg_temp.expect(p_label || ' 해제는 끝남', (pg_temp.d(p_k)).released_at is not null, true);
  perform pg_temp.expect(p_label || ' 프리미엄 학적 없음', pg_temp.premium_rows(p_k), 0::bigint);
  perform pg_temp.expect(p_label || ' 소속은 프리미엄에 남음', pg_temp.tenant_of(p_k), pg_temp.id('P'));
end $$;

-- WC080: 이름 끝에 공백이 있는 그룹은 이름으로 다시 찾지 못한다.
insert into public.class_groups (tenant_id, name) values (pg_temp.id('A'), 'H ');
insert into public.classes (tenant_id, school_year, grade, group_id, name)
  select pg_temp.id('A'), 2026, null, id, 'HM' from public.class_groups where name = 'H ';
select pg_temp.mk_student('f1', 'A');
update public.student_enrollments set class_id = (select id from public.classes where name = 'HM') where student_id = pg_temp.id('f1');
select pg_temp.designate('f1');
select pg_temp.failed('f1', 'WC080', 'WC080');

-- WC096: 직전 기관에 같은 번호의 회원이 생겼다.
select pg_temp.mk_student('f2', 'A');
update public.profiles set phone = '01077770000' where id = pg_temp.id('f2');
select pg_temp.designate('f2');
select pg_temp.mk_student('f2b', 'A');
update public.profiles set phone = '010-7777-0000' where id = pg_temp.id('f2b');
select pg_temp.failed('f2', 'WC096', 'WC096');
-- 소속 정리 필요 학생을 다시 지정하면 직전 값이 처음 소속이다.
select pg_temp.designate('f2');
select pg_temp.expect('재지정의 직전 소속', (pg_temp.d('f2')).prev_tenant_id, pg_temp.id('A'));
select pg_temp.expect('재지정 반', format('%s,%s', (pg_temp.enr('f2')).class_id = pg_temp.id('C1'), (pg_temp.enr('f2')).needs_confirm), 't,f');
update public.profiles set phone = '01088880000' where id = pg_temp.id('f2b');
select pg_temp.expect('재지정 해제', (select coalesce(restore_error, '-') from pg_temp.release('f2')), '-');
select pg_temp.expect('처음 소속으로', pg_temp.tenant_of('f2'), pg_temp.id('A'));

-- WC100: 돌아갈 학년도의 학적이 다른 기관에 남아 있다.
select pg_temp.mk_student('f3', 'A');
select pg_temp.designate('f3');
update public.tenants set school_year = 2027 where id = pg_temp.id('A');
insert into public.student_enrollments (tenant_id, student_id, school_year, grade, status, graduated_at)
  values (pg_temp.id('T'), pg_temp.id('f3'), 2027, null, 'graduated', now());
select pg_temp.failed('f3', 'WC100', 'WC100');
update public.tenants set school_year = 2026 where id = pg_temp.id('A');

-- 번호 중복.
select pg_temp.mk_student('f4', 'S', '고1', null, '1', 7::smallint);
select pg_temp.designate('f4');
select pg_temp.mk_student('f4b', 'S', '고1', null, '1', 7::smallint);
select pg_temp.failed('f4', 'WC077', '번호 중복');

-- 소속 없음끼리의 휴대폰 충돌.
select pg_temp.mk_student('f5', null);
update public.profiles set phone = '01066660000' where id = pg_temp.id('f5');
select pg_temp.designate('f5');
select pg_temp.mk_student('f5b', null);
update public.profiles set phone = '01066660000' where id = pg_temp.id('f5b');
select pg_temp.failed('f5', '23505', '휴대폰 충돌');

-- 직전 기관이 프리미엄으로 바뀌었다.
select pg_temp.mk_student('f6', 'T');
select pg_temp.designate('f6');
update public.tenants set product_kind = '프리미엄' where id = pg_temp.id('T');
select pg_temp.failed('f6', 'WC197', '직전 기관 종류 변경');
update public.tenants set product_kind = '일반' where id = pg_temp.id('T');

-- 직전에 소속이 없던 학생.
select pg_temp.mk_student('z1', null);
select pg_temp.designate('z1');
select pg_temp.expect('소속 없던 학생 해제', (select coalesce(restore_error, '-') from pg_temp.release('z1')), '-');
select pg_temp.expect('소속 없음으로', pg_temp.tenant_of('z1'), null::uuid);
select pg_temp.expect('학적 없음', (select count(*) from public.student_enrollments where student_id = pg_temp.id('z1')), 0::bigint);

-- 직전 학적이 없던 학생(소속만 있음).
select pg_temp.mk_student('z2', 'S');
delete from public.student_enrollments where student_id = pg_temp.id('z2');
select pg_temp.designate('z2');
select pg_temp.expect('학적 없던 학생 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('z2')), '-,t');
select pg_temp.expect('학적 없던 학생의 소속', pg_temp.tenant_of('z2'), pg_temp.id('S'));

-- 직전 반을 지운 뒤에도 해제된다.
insert into public.classes (tenant_id, school_year, grade, name) values (pg_temp.id('S'), 2026, '고1', '9');
select pg_temp.mk_student('z3', 'S', '고1', null, '9');
select pg_temp.designate('z3');
delete from public.classes where tenant_id = pg_temp.id('S') and name = '9';
select pg_temp.expect('지운 반', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('z3')), '-,t');

-- 두 기관의 학년도가 다르면 학년과 반이 비고 소속만 돌아온다.
select pg_temp.mk_student('y1', 'B');
select pg_temp.designate('y1');
select pg_temp.expect('학년도 다름', (select coalesce(restore_error, '-') from pg_temp.release('y1')), '-');
select pg_temp.expect('학년도 다름: 학적의 학년과 반',
  (select format('%s,%s,%s', tenant_id = pg_temp.id('B'), grade is null, class_id is null) from pg_temp.enr('y1')), 't,t,t');
select pg_temp.expect('학생 정보의 학년은 그대로', (select grade from public.student_profiles where profile_id = pg_temp.id('y1')), '고1');

-- 지정 중에 졸업한 학생.
select pg_temp.mk_student('w1', 'S', '고3');
select pg_temp.designate('w1', 'C1', '고3');
update public.student_enrollments set status = 'graduated', graduated_at = now() where student_id = pg_temp.id('w1');
select pg_temp.expect('졸업한 학생 해제', (select coalesce(restore_error, '-') from pg_temp.release('w1')), '-');
select pg_temp.expect('졸업 행까지 삭제', pg_temp.premium_rows('w1'), 0::bigint);
select pg_temp.expect('졸업생은 학년 없이 돌아온다', (pg_temp.enr('w1')).grade, null);

-- 학년도 넘김 뒤 해제: 학년이 내려가지 않고 옛 기관에 반이 새로 생기지 않는다.
insert into public.classes (tenant_id, school_year, grade, name) values (pg_temp.id('S'), 2026, '고1', '2');
select pg_temp.mk_student('r1', 'S', '고1', null, '2');
select pg_temp.designate('r1');
update public.tenants set school_year = 2027 where id in (pg_temp.id('S'), pg_temp.id('P'));
update public.student_profiles set grade = '고2' where profile_id = pg_temp.id('r1');
truncate before_classes; insert into before_classes select count(*) from public.classes;
select pg_temp.expect('넘김 뒤 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('r1')), '-,t');
select pg_temp.expect('넘김 뒤 학년', format('%s,%s', (pg_temp.enr('r1')).grade, (pg_temp.enr('r1')).school_year), '고2,2027');
select pg_temp.expect('옛 기관에 반이 새로 생기지 않는다', (select count(*) from public.classes), (select n from before_classes));
update public.tenants set school_year = 2026 where id in (pg_temp.id('S'), pg_temp.id('P'));

-- =====================================================================
-- 학년 없는 학생 (ADM-001)
-- =====================================================================
create function pg_temp.sp_grade(p_k text) returns text
language sql as $$ select grade from public.student_profiles where profile_id = pg_temp.id(p_k) $$;

select pg_temp.mk_student(x.k, 'S', '고1', null, '1') from (values ('q1'), ('q2'), ('q3'), ('q4')) x(k);
update public.student_profiles set grade = 'N수' where profile_id = pg_temp.id('q2');

select pg_temp.designate('q1', 'C1', '졸업');
select pg_temp.expect('졸업 지정의 학적 학년과 반', format('%s,%s', (pg_temp.enr('q1')).grade is null, (pg_temp.enr('q1')).class_id = pg_temp.id('C1')), 't,t');
select pg_temp.expect('졸업 지정의 학생 정보', pg_temp.sp_grade('q1'), '졸업');
select pg_temp.designate('q2', 'C1', '고3');
select pg_temp.expect('N수였던 학생을 고3으로 지정', format('%s,%s', (pg_temp.enr('q2')).grade, pg_temp.sp_grade('q2')), '고3,고3');
select pg_temp.designate('q3', 'C1', 'N수');
select pg_temp.expect('N수 지정', format('%s,%s', (pg_temp.enr('q3')).grade is null, pg_temp.sp_grade('q3')), 't,N수');
select pg_temp.designate('q4', 'C1', '해당 없음');
select pg_temp.expect('해당 없음은 학생 정보를 두고 학적 학년만 비운다', format('%s,%s', (pg_temp.enr('q4')).grade is null, pg_temp.sp_grade('q4')), 't,고1');
select pg_temp.expect('해당 없음 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('q4')), '-,f');
select pg_temp.expect('해당 없음 해제 뒤 학년과 반', format('%s,%s', (pg_temp.enr('q4')).grade, (pg_temp.enr('q4')).class_id = pg_temp.id('S1')), '고1,t');
select pg_temp.expect('졸업 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('q1')), '-,t');

-- 학생 정보 행이 없던 학생도 같은 학년도에 해제하면 학년, 반, 번호가 돌아온다.
insert into public.classes (tenant_id, school_year, grade, name) values (pg_temp.id('S'), 2026, '고2', '3');
select pg_temp.mk_student('q5', 'S', '고2', null, '3', 9::smallint);
delete from public.student_profiles where profile_id = pg_temp.id('q5');
select pg_temp.designate('q5', 'C1', '고2');
select pg_temp.expect('학생 정보 행을 만든다', pg_temp.sp_grade('q5'), '고2');
select pg_temp.expect('행 없던 학생 해제', (select format('%s,%s', coalesce(restore_error, '-'), class_needed) from pg_temp.release('q5')), '-,f');
select pg_temp.expect('행 없던 학생의 학년, 반, 번호',
  (select format('%s,%s,%s', e.grade, c.name, e.number) from pg_temp.enr('q5') e join public.classes c on c.id = e.class_id), '고2,3,9');
select pg_temp.mk_student('q6', null);
delete from public.student_profiles where profile_id = pg_temp.id('q6');
select pg_temp.designate('q6', 'C1', '해당 없음');
select pg_temp.expect('해당 없음은 행을 만들지 않는다', (select count(*) from public.student_profiles where profile_id = pg_temp.id('q6')), 0::bigint);

-- 올해 졸업 기록이 옛 기관에 남은 학생.
select pg_temp.mk_student('q7', 'S', '고3');
update public.student_enrollments set status = 'graduated', graduated_at = now() where student_id = pg_temp.id('q7');
truncate before_classes; insert into before_classes select count(*) from public.classes;
select pg_temp.expect_error('올해 졸업 기록이 옛 기관에 남은 학생', $q$select pg_temp.designate('q7', 'C1', '졸업')$q$, 'WC100');
select pg_temp.expect('거절하면 남는 것이 없다', format('%s,%s,%s,%s,%s',
    (select count(*) from public.premium_designations where student_id = pg_temp.id('q7')),
    pg_temp.tenant_of('q7') = pg_temp.id('S'), (pg_temp.enr('q7')).status, pg_temp.sp_grade('q7'),
    (select count(*) from public.classes) - (select n from before_classes)),
  '0,t,graduated,고3,0');

-- 반이 있으면 학년이 있다. 프리미엄 기관의 다학년 반만 예외다.
select pg_temp.mk_student('q8', 'A', '고1', 'G', 'M');
select pg_temp.mk_student('q9', 'S', '고1', null, '1');
select pg_temp.expect_error('일반 학원 다학년 반의 빈 학년',
  format('update public.student_enrollments set grade = null where student_id = %L', pg_temp.id('q8')), '23514');
select pg_temp.expect_error('일반 학교 반의 빈 학년은 학년 불일치보다 먼저',
  format('update public.student_enrollments set grade = null where student_id = %L', pg_temp.id('q9')), '23514');
select pg_temp.expect_error('학년 불일치는 그대로',
  format('update public.student_enrollments set grade = ''고2'' where student_id = %L', pg_temp.id('q9')), '23503');
select pg_temp.expect_error('명단의 학년 학급 빈 학년은 그대로',
  format('insert into public.roster_pending_students (tenant_id, school_year, name, class_id) values (%L, 2026, ''x'', %L)',
    pg_temp.id('S'), pg_temp.id('S1')), '23503');
insert into public.roster_pending_students (tenant_id, school_year, name, class_id) values (pg_temp.id('A'), 2026, 'x', pg_temp.id('AM'));
insert into public.classes (tenant_id, school_year, grade, name) values (pg_temp.id('P'), 2026, '고1', 'PG');
select pg_temp.expect_error('프리미엄 학년 학급의 학년 불일치',
  format('update public.student_enrollments set class_id = (select id from public.classes where name = ''PG'') where student_id = %L', pg_temp.id('q2')), '23503');
select pg_temp.expect_error('프리미엄 학년 학급에 학년 비우기',
  format('update public.student_enrollments set grade = null, class_id = (select id from public.classes where name = ''PG'') where student_id = %L', pg_temp.id('q2')), '23514');

-- =====================================================================
-- 권한과 보관
-- =====================================================================
set local role authenticated;
select pg_temp.expect_error('authenticated 는 지정 함수를 못 부른다',
  'select public.fn_premium_designate(null, null, null, null, null, null, null, null, null, null, null, null, null, null)', '42501');
select pg_temp.expect_error('authenticated 는 수정 함수를 못 부른다',
  'select public.fn_premium_update(null, null, null, null, null, null, null, null, null, null, null, null)', '42501');
select pg_temp.expect_error('authenticated 는 해제 함수를 못 부른다', 'select * from public.fn_premium_release(null, null, null, null)', '42501');
set local role anon;
select pg_temp.expect_error('anon 은 지정 함수를 못 부른다',
  'select public.fn_premium_designate(null, null, null, null, null, null, null, null, null, null, null, null, null, null)', '42501');
select pg_temp.expect_error('anon 은 해제 함수를 못 부른다', 'select * from public.fn_premium_release(null, null, null, null)', '42501');
reset role;

delete from public.admin_access_logs where resource_key = 'premiumDesignations';
insert into public.admin_access_logs (actor_email, actor_kind, action, resource_key, created_at)
select 'a@test.local', 'hq', a.action, 'premiumDesignations', now() - a.age
  from (values ('premium_designate', interval '2 years 6 months'), ('premium_release', interval '2 years 6 months'),
               ('premium_end_date', interval '2 years 6 months'), ('premium_contract_parent', interval '2 years 6 months'),
               ('premium_consent', interval '2 years 6 months'), ('premium_material_upload', interval '2 years 6 months'),
               ('student_entry_start', interval '2 years 6 months'), ('student_entry_end', interval '2 years 6 months'),
               ('premium_designate', interval '3 years 1 day'), ('premium_release', interval '3 years 1 day')) a(action, age);
select access_logs_deleted > 0 from public.fn_purge_b2b_retention();
select pg_temp.expect('지정과 해제만 3년 남는다',
  (select string_agg(action, ',' order by action) from public.admin_access_logs where resource_key = 'premiumDesignations'),
  'premium_designate,premium_release');

rollback;
