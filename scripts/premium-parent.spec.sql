-- =====================================================================
-- 이용 기간과 학부모 판정, 그 판정을 쓰는 곳 (U2)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/premium-parent.spec.sql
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
create function pg_temp.act_as(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_k), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.mk_coupon(p_k text, p_first boolean, p_after30 boolean) returns void language plpgsql as $$
declare
  v uuid;
begin
  insert into public.coupons (title, slug, grant_type, max_uses_per_user, discount_type, discount_amount, min_amount,
    is_active, is_draft, no_expiry, grant_on_first_order, grant_after_30_days)
  values (p_k, 'pn-' || p_k, 'granted', 1, 'amount', 1000, 0, true, false, true, p_first, p_after30)
  returning id into v;
  insert into fx values (p_k, v);
end $$;
create function pg_temp.mk_order(p_id text, p_parent text, p_student text) returns void language sql as $$
  insert into public.orders (id, user_id, parent_profile_id, student_profile_id, status, list_amount, discount_amount, amount,
    customer_email, approval_method, approval_status, responded_at)
  values (p_id, pg_temp.id(p_parent), pg_temp.id(p_parent), pg_temp.id(p_student), 'pending', 1000, 0, 1000,
    'pn@test.local', 'parent_pays', 'approved', now())
$$;
create function pg_temp.grants(p_coupon text, p_user text) returns integer language sql as $$
  select count(*)::integer from public.coupon_grants where coupon_id = pg_temp.id(p_coupon) and user_id = pg_temp.id(p_user)
$$;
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


create function pg_temp.approve(p_parent text, p_student text) returns void language plpgsql as $$
begin
  update public.parent_child_links set status = 'pending' where student_id = pg_temp.id(p_student);
  update public.parent_child_links set status = 'approved'
   where student_id = pg_temp.id(p_student) and parent_id = pg_temp.id(p_parent);
end $$;
create function pg_temp.link(p_student text) returns void language sql as $$
  insert into public.parent_child_links (parent_id, student_id, status) values
    (pg_temp.id('mom'), pg_temp.id(p_student), 'approved'),
    (pg_temp.id('dad'), pg_temp.id(p_student), 'pending')
$$;
create function pg_temp.view(p_parent text, p_from timestamptz default now(), p_to timestamptz default now(), p_student text default 's1')
returns boolean language sql as $$
  select public.fn_premium_parent_can_view(pg_temp.id(p_parent), pg_temp.id(p_student), p_from, p_to)
$$;
create function pg_temp.in_period(p_student text default 's1') returns boolean language sql as $$
  select public.fn_premium_in_period(pg_temp.id(p_student))
$$;
-- 지난 날짜와 앞날의 지정은 함수가 거절하거나 만들 수 없어 기록을 직접 옮긴다.
create function pg_temp.set_period(p_start integer, p_end integer, p_released timestamptz default null, p_student text default 's1')
returns void language sql as $$
  update public.premium_designations
     set start_date = pg_temp.today() + p_start, end_date = pg_temp.today() + p_end, released_at = p_released
   where id = (pg_temp.d(p_student)).id
$$;

select pg_temp.mk_student('s1', 'S', '고1', null, '1', 3::smallint);
select pg_temp.link('s1');

-- =====================================================================
-- 지정된 적 없는 학생
-- =====================================================================
select pg_temp.expect('지정 없으면 이용 기간이 아니다', pg_temp.in_period(), false);
select pg_temp.expect('승인된 학부모는 본다', pg_temp.view('mom'), true);
select pg_temp.expect('대기 중인 연결은 못 본다', pg_temp.view('dad'), false);
select pg_temp.expect('연결 없는 사람은 못 본다', pg_temp.view('stranger'), false);
select pg_temp.expect('자료 시각이 비면 닫는다', pg_temp.view('mom', null, now()), false);
select pg_temp.expect('시작이 끝보다 늦으면 닫는다', pg_temp.view('mom', now(), now() - interval '1 second'), false);

-- =====================================================================
-- 이용 기간 안 (COM-002, PAR-001)
-- =====================================================================
-- 지정 전에 받은 쿠폰.
select pg_temp.mk_coupon('before', false, false);
select pg_temp.act_as('admin');
select public.fn_grant_coupon(pg_temp.id('before'), pg_temp.id('mom'));
select set_config('request.jwt.claims', '', true);

select pg_temp.designate('s1', p_parent => 'mom');
select pg_temp.expect('지정 전에 받은 쿠폰은 남는다', pg_temp.grants('before', 'mom'), 1);
select pg_temp.expect('지정하면 이용 기간 안', pg_temp.in_period(), true);
select pg_temp.expect('계약 학부모이고 선택 동의', pg_temp.view('mom'), true);
update public.premium_designations set parent_share_consent = false where student_id = pg_temp.id('s1');
select pg_temp.expect('선택 동의가 없으면 못 본다', pg_temp.view('mom'), false);
update public.premium_designations set parent_share_consent = true where student_id = pg_temp.id('s1');
select pg_temp.approve('dad', 's1');
select pg_temp.expect('계약 학부모가 아니면 못 본다', pg_temp.view('dad'), false);
select pg_temp.expect('연결이 끊긴 계약 학부모는 바로 닫힌다', pg_temp.view('mom'), false);
update public.premium_designations set contract_parent_id = pg_temp.id('dad') where student_id = pg_temp.id('s1');
select pg_temp.expect('새 계약 학부모는 본다', pg_temp.view('dad'), true);
select pg_temp.approve('mom', 's1');
select pg_temp.expect('계약 학부모를 바꾼 직후 옛 학부모는 못 본다', pg_temp.view('mom'), false);
update public.premium_designations set contract_parent_id = pg_temp.id('mom') where student_id = pg_temp.id('s1');

-- 경계는 지정 기록 시간대의 날짜다(45분 차).
select pg_temp.set_period(0, 0);
select pg_temp.expect('시작일과 종료일이 오늘이면 안', pg_temp.in_period(), true);
select pg_temp.set_period(1, 30);
select pg_temp.expect('시작 전', pg_temp.in_period(), false);
select pg_temp.set_period(-10, -1);
select pg_temp.expect('종료 다음 날', pg_temp.in_period(), false);
select public.fn_premium_update(pg_temp.id('admin'), '203.0.113.7', d.id, d.version, d.start_date, pg_temp.today() + 5,
  d.time_zone, d.phone, d.birth_date, d.contract_parent_id, d.under14_consent, d.parent_share_consent)
  from pg_temp.d('s1') d;
select pg_temp.expect('끝난 지정의 종료일을 늘리면 바로 이용 기간', pg_temp.in_period(), true);

-- 같은 경계를 다른 시간대로도 본다.
update public.premium_designations
   set time_zone = 'Asia/Seoul', start_date = pg_temp.today('Asia/Seoul'), end_date = pg_temp.today('Asia/Seoul')
 where id = (pg_temp.d('s1')).id;
select pg_temp.expect('다른 시간대: 시작일과 종료일이 오늘이면 안', pg_temp.in_period(), true);
update public.premium_designations set start_date = start_date - 1, end_date = end_date - 1 where id = (pg_temp.d('s1')).id;
select pg_temp.expect('다른 시간대: 종료 다음 날', pg_temp.in_period(), false);
select pg_temp.approve('dad', 's1');
select pg_temp.expect('다른 시간대: 종료일 끝 직전 자료는 닫힌다',
  pg_temp.view('dad', public.fn_day_start(pg_temp.today('Asia/Seoul'), 'Asia/Seoul') - interval '1 second',
    public.fn_day_start(pg_temp.today('Asia/Seoul'), 'Asia/Seoul') - interval '1 second'), false);
select pg_temp.expect('다른 시간대: 종료일 다음 날 0시 자료는 열린다',
  pg_temp.view('dad', public.fn_day_start(pg_temp.today('Asia/Seoul'), 'Asia/Seoul'),
    public.fn_day_start(pg_temp.today('Asia/Seoul'), 'Asia/Seoul')), true);
update public.premium_designations set time_zone = 'Pacific/Chatham' where id = (pg_temp.d('s1')).id;
select pg_temp.approve('mom', 's1');

-- =====================================================================
-- 제한 구간과 자료 구간
-- =====================================================================
select pg_temp.approve('dad', 's1');
-- 종료일이 지났고 해제 전.
select pg_temp.set_period(-10, -3);
select pg_temp.expect('종료 뒤에 만든 자료는 일반 학부모에게 열린다', pg_temp.view('dad'), true);
select pg_temp.expect('기간 중 자료는 종료 뒤에도 닫힌다', pg_temp.view('dad', now() - interval '5 days', now() - interval '5 days'), false);

-- 해제한 지정.
select pg_temp.set_period(-10, 30, now() - interval '1 day');
select pg_temp.expect('해제하면 이용 기간이 아니다', pg_temp.in_period(), false);
select pg_temp.expect('해제 뒤에 만든 자료는 열린다', pg_temp.view('dad'), true);
select pg_temp.expect('해제 뒤에도 기간 중 진단(시작과 끝이 같음)은 닫힌다',
  pg_temp.view('dad', now() - interval '5 days', now() - interval '5 days'), false);
select pg_temp.expect('지정 전에 완성한 자료는 다시 열린다',
  pg_temp.view('dad', now() - interval '20 days', now() - interval '15 days'), true);
select pg_temp.expect('지정 전에 만들고 기간 중 완성한 자료는 닫힌다',
  pg_temp.view('dad', now() - interval '20 days', now() - interval '5 days'), false);
select pg_temp.approve('mom', 's1');
select pg_temp.expect('해제 뒤 계약 학부모는 기간 중 자료를 본다',
  pg_temp.view('mom', now() - interval '5 days', now() - interval '5 days'), true);
update public.premium_designations set parent_share_consent = false where student_id = pg_temp.id('s1');
select pg_temp.expect('해제 뒤 동의 철회', pg_temp.view('mom', now() - interval '5 days', now() - interval '5 days'), false);
update public.premium_designations set parent_share_consent = true where student_id = pg_temp.id('s1');

-- 시작 전에 해제하면 구간이 비어 있다.
select pg_temp.approve('dad', 's1');
select pg_temp.set_period(5, 30, now());
select pg_temp.expect('시작 전 해제는 아무것도 닫지 않는다', pg_temp.view('dad', now(), now() + interval '20 days'), true);

-- 겹치는 지정 둘은 모두 통과해야 한다.
select pg_temp.set_period(-10, 30, now() - interval '1 day');
-- 진짜 해제는 프리미엄 기관의 학적을 지운다.
delete from public.student_enrollments where student_id = pg_temp.id('s1') and tenant_id = pg_temp.id('P');
select pg_temp.designate('s1', p_parent => 'dad');
select pg_temp.expect('새 지정의 계약 학부모는 지금 자료를 본다', pg_temp.view('dad'), true);
select pg_temp.expect('앞 지정을 통과하지 못하면 닫힌다', pg_temp.view('dad', now() - interval '5 days', now()), false);
select pg_temp.approve('mom', 's1');
select pg_temp.expect('뒤 지정을 통과하지 못하면 닫힌다', pg_temp.view('mom', now() - interval '5 days', now()), false);

-- =====================================================================
-- 자녀 목록 (fn_parent_children)
-- =====================================================================
insert into public.programs (program_key, name, sort_order) values ('diagnose', '학습진단', 1) on conflict (program_key) do nothing;
select pg_temp.mk_student('s2', null, '고1');
select pg_temp.link('s2');
insert into public.program_access_grants (profile_id, program_key, granted_by, granted_by_actor, granted_sessions, starts_at)
  values (pg_temp.id('s2'), 'diagnose', 'admin', pg_temp.id('admin'), 1, now() - interval '1 day');
select pg_temp.designate('s2', p_parent => 'mom');
create function pg_temp.child(p_parent text) returns table(services integer, name text, status text) language plpgsql as $$
begin
  perform pg_temp.act_as(p_parent);
  return query select jsonb_array_length(c.services), c.student_name, c.link_status
    from public.fn_parent_children() c where c.student_profile_id = pg_temp.id('s2');
end $$;
select pg_temp.expect('계약 학부모는 이용 내역을 본다', (pg_temp.child('mom')).services, 1);
update public.premium_designations set parent_share_consent = false where student_id = pg_temp.id('s2');
select pg_temp.expect('동의 없으면 이용 내역이 빈다', (pg_temp.child('mom')).services, 0);
select pg_temp.expect('이름은 남는다', (pg_temp.child('mom')).name, 'pa-s2@test.local');
select pg_temp.expect('연결 상태는 남는다', (pg_temp.child('mom')).status, 'approved');
update public.premium_designations set parent_share_consent = true where student_id = pg_temp.id('s2');
select pg_temp.approve('dad', 's2');
select pg_temp.expect('계약 학부모가 아니면 이용 내역이 빈다', (pg_temp.child('dad')).services, 0);
select pg_temp.set_period(-10, -1, null, 's2');
select pg_temp.expect('이용 기간이 끝나면 지금처럼 보인다', (pg_temp.child('dad')).services, 1);
select pg_temp.set_period(-10, 30, null, 's2');
select set_config('request.jwt.claims', '', true);

-- =====================================================================
-- 네 표의 학부모 직접 조회
-- =====================================================================
insert into public.activity_records (profile_id, source_program, status) values (pg_temp.id('s2'), 'self', 'draft');
with a as (insert into public.diagnosis_attempts (id, profile_id, kind) values (gen_random_uuid(), pg_temp.id('s2'), 'free') returning id)
insert into public.diagnosis_reports (attempt_id, profile_id, schema_version, diagnosed_at, snapshot, payload)
select a.id, pg_temp.id('s2'), '1', now(), '{}', '{}' from a;
with r as (insert into public.growth_reports (profile_id) values (pg_temp.id('s2')) returning id)
insert into public.growth_plan_items (report_id, profile_id, program, title, priority, period)
select r.id, pg_temp.id('s2'), 'self', 't', 'required', 'semester' from r;

create function pg_temp.visible(p_as text) returns text language plpgsql as $$
declare
  v text;
  s uuid := pg_temp.id('s2');
begin
  perform pg_temp.act_as(p_as);
  set local role authenticated;
  select concat_ws('/',
    (select count(*) from public.activity_records where profile_id = s),
    (select count(*) from public.diagnosis_reports where profile_id = s),
    (select count(*) from public.growth_plan_items where profile_id = s),
    (select count(*) from public.student_profiles where profile_id = s)) into v;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
select pg_temp.expect('학부모 토큰으로는 0행', pg_temp.visible('dad'), '0/0/0/0');
select pg_temp.expect('본인은 읽는다', pg_temp.visible('s2'), '1/1/1/1');
select pg_temp.expect('본사 관리자는 읽는다', pg_temp.visible('admin'), '1/1/1/1');

-- =====================================================================
-- 새 함수는 서버만 부른다
-- =====================================================================
set local role anon;
select pg_temp.expect_error('anon 이용 기간', 'select public.fn_premium_in_period(pg_temp.id(''s1''))', '42501');
select pg_temp.expect_error('anon 학부모 판정', 'select public.fn_premium_parent_can_view(pg_temp.id(''mom''), pg_temp.id(''s1''), now(), now())', '42501');
select pg_temp.expect_error('anon 쿠폰 제외', 'select public.fn_premium_coupon_excluded(pg_temp.id(''s1''))', '42501');
set local role authenticated;
select pg_temp.expect_error('authenticated 이용 기간', 'select public.fn_premium_in_period(pg_temp.id(''s1''))', '42501');
select pg_temp.expect_error('authenticated 학부모 판정', 'select public.fn_premium_parent_can_view(pg_temp.id(''mom''), pg_temp.id(''s1''), now(), now())', '42501');
select pg_temp.expect_error('authenticated 쿠폰 제외', 'select public.fn_premium_coupon_excluded(pg_temp.id(''s1''))', '42501');
reset role;
select pg_temp.expect('search_path 고정',
  (select count(*) from pg_proc where proname in ('fn_premium_in_period', 'fn_premium_parent_can_view', 'fn_premium_coupon_excluded')
    and array_to_string(proconfig, ',') like 'search_path=%'), 3::bigint);

-- =====================================================================
-- 쿠폰 제외
-- =====================================================================
update public.premium_designations set contract_parent_id = pg_temp.id('mom') where student_id = pg_temp.id('s2') and released_at is null;
update public.premium_designations set released_at = now() where student_id = pg_temp.id('s1') and released_at is null;
select pg_temp.mk_coupon('manual', false, false);
select pg_temp.act_as('admin');
select pg_temp.expect_error('지정 학생 발급', 'select public.fn_grant_coupon(pg_temp.id(''manual''), pg_temp.id(''s2''))', 'WC004');
select pg_temp.expect_error('계약 학부모 발급', 'select public.fn_grant_coupon(pg_temp.id(''manual''), pg_temp.id(''mom''))', 'WC004');
select public.fn_grant_coupon(pg_temp.id('manual'), pg_temp.id('dad'));
select public.fn_grant_coupon(pg_temp.id('manual'), pg_temp.id('s1'));
select pg_temp.expect('다른 학부모는 받는다', pg_temp.grants('manual', 'dad'), 1);
select pg_temp.expect('해제한 학생은 받는다', pg_temp.grants('manual', 's1'), 1);
select set_config('request.jwt.claims', '', true);

select pg_temp.mk_coupon('first', true, false);
select pg_temp.mk_coupon('after30', false, true);
select pg_temp.mk_order('pp-mom', 'mom', 's2');
update public.orders set status = 'paid', paid_at = now() - interval '30 days' where id = 'pp-mom';
select pg_temp.mk_order('pp-dad', 'dad', 's2');
update public.orders set status = 'paid', paid_at = now() - interval '30 days' where id = 'pp-dad';
select public.fn_grant_after_30_days_coupons(now());
select pg_temp.expect('주문은 그대로 확정된다', (select count(*) from public.orders where id = 'pp-mom' and status = 'paid'), 1::bigint);
select pg_temp.expect('계약 학부모 첫 주문 쿠폰 없음', pg_temp.grants('first', 'mom'), 0);
select pg_temp.expect('계약 학부모 30일 쿠폰 없음', pg_temp.grants('after30', 'mom'), 0);
select pg_temp.expect('다른 학부모 첫 주문 쿠폰', pg_temp.grants('first', 'dad'), 1);
select pg_temp.expect('다른 학부모 30일 쿠폰', pg_temp.grants('after30', 'dad'), 1);

-- =====================================================================
-- 탈퇴 (fn_delete_account)
-- =====================================================================
create function pg_temp.notify(p_recipient text, p_student text, p_key text) returns void language sql as $$
  insert into public.premium_notifications (recipient_id, student_id, designation_id, notification_id, content, event_key)
  values (pg_temp.id(p_recipient), pg_temp.id(p_student), (pg_temp.d(p_student)).id, 'N-01', 'x', p_key)
$$;
select pg_temp.notify('mom', 's2', 'k1'), pg_temp.notify('s2', 's2', 'k2'), pg_temp.notify('dad', 's2', 'k3');
select pg_temp.mk_student('s3', 'S', '고1', null, '1', 4::smallint);
select pg_temp.link('s3');
select pg_temp.designate('s3', p_parent => 'mom');
select pg_temp.notify('mom', 's3', 'k4'), pg_temp.notify('s3', 's3', 'k5');

-- 계약 학부모의 탈퇴는 지정을 두고 받은 알림만 지운다. 결제 기록이 있어 익명화된다.
select pg_temp.expect('계약 학부모 익명화', public.fn_delete_account(pg_temp.id('mom')), 'anonymized');
select pg_temp.expect('학부모가 받은 알림 삭제',
  (select count(*) from public.premium_notifications where recipient_id = pg_temp.id('mom')), 0::bigint);
select pg_temp.expect('학생의 지정은 열려 있다', (pg_temp.d('s3')).released_at is null, true);

-- 학생 자료, 회차, 컨설턴트 진입 기록. 다른 학생 것은 남는다.
insert into public.premium_rounds (student_id, school_year, item, round, status)
  select pg_temp.id(k), 2026, 'i', 1, '등록' from (values ('s1'), ('s2')) x(k);
-- s2 의 자료는 회차에 매인다. 탈퇴가 외래키에 막히지 않고 둘 다 지워야 한다.
insert into public.premium_materials (kind, student_id, round_id, file_name, storage_path, size_bytes, format)
  select case when x.k = 's2' then '정기' else '안내문' end, pg_temp.id(x.k), r.id, 'f.pdf', 'pa/' || x.k, 1, 'pdf'
    from (values ('s1'), ('s2')) x(k)
    left join public.premium_rounds r on r.student_id = pg_temp.id(x.k) and x.k = 's2';
insert into public.premium_entry_sessions (consultant_id, student_id, tenant_id, service, expires_at)
  select pg_temp.id(c), pg_temp.id(k), pg_temp.id('P'), 'diagnose', now() + interval '1 hour' from (values ('stranger', 's1'), ('admin', 's2')) x(c, k);
create function pg_temp.premium_data(p_k text) returns text language sql as $$
  select concat_ws('/',
    (select count(*) from public.premium_materials where student_id = pg_temp.id(p_k)),
    (select count(*) from public.premium_rounds where student_id = pg_temp.id(p_k)),
    (select count(*) from public.premium_entry_sessions where student_id = pg_temp.id(p_k)))
$$;
select pg_temp.expect('탈퇴할 학생의 자료는 회차에 매여 있다',
  (select count(*) from public.premium_materials where student_id = pg_temp.id('s2') and round_id is not null), 1::bigint);
select pg_temp.mk_order('pp-s2', 'dad', 's2');
select pg_temp.expect('지정 학생 익명화', public.fn_delete_account(pg_temp.id('s2')), 'anonymized');
select pg_temp.expect('탈퇴한 학생의 자료, 회차, 진입 기록이 없다', pg_temp.premium_data('s2'), '0/0/0');
select pg_temp.expect('다른 학생의 자료, 회차, 진입 기록은 남는다', pg_temp.premium_data('s1'), '1/1/1');
select pg_temp.expect('지정이 닫힌다', (pg_temp.d('s2')).released_at is not null, true);
select pg_temp.expect('version 이 오른다', (pg_temp.d('s2')).version > 1, true);
select pg_temp.expect('휴대폰과 생년월일이 남지 않는다', (select count(*) from public.premium_designations
  where student_id = pg_temp.id('s2') and (phone is not null or birth_date is not null)), 0::bigint);
select pg_temp.expect('학생에 관한 알림이 남지 않는다',
  (select count(*) from public.premium_notifications where student_id = pg_temp.id('s2')), 0::bigint);
select pg_temp.expect('해제 감사 기록', (select count(*) from public.admin_access_logs
  where action = 'premium_release' and target_id = pg_temp.id('s2') and actor_kind = 'hq' and actor_login_id = 'system'), 1::bigint);
select pg_temp.expect('탈퇴로 해제한 까닭', (select meta ->> 'reason' from public.admin_access_logs
  where action = 'premium_release' and target_id = pg_temp.id('s2')), 'account_delete');
select pg_temp.expect('다른 학생의 알림은 남는다',
  (select count(*) from public.premium_notifications where event_key = 'k5'), 1::bigint);

select pg_temp.expect('결제 기록 없는 지정 학생 삭제', public.fn_delete_account(pg_temp.id('s3')), 'deleted');
select pg_temp.expect('지정과 알림이 함께 사라진다',
  (select count(*) from public.premium_designations where student_id = pg_temp.id('s3'))
  + (select count(*) from public.premium_notifications where student_id = pg_temp.id('s3')), 0::bigint);
select pg_temp.expect('삭제한 지정 학생의 해제 감사 기록', (select count(*) from public.admin_access_logs
  where action = 'premium_release' and target_id = pg_temp.id('s3') and actor_login_id = 'system'), 1::bigint);

-- =====================================================================
-- 계약 만료 익명화 (fn_anonymize_expired_b2b_members)
-- =====================================================================
select pg_temp.mk_student('s4', 'S', '고1', null, '1', 5::smallint);
select pg_temp.mk_student('s5', 'S', '고1', null, '1', 6::smallint);
select pg_temp.link('s4'), pg_temp.link('s5');
select pg_temp.approve('dad', 's4'), pg_temp.approve('dad', 's5');
select pg_temp.designate('s4', p_parent => 'dad'), pg_temp.designate('s5', p_parent => 'dad');
select pg_temp.notify('dad', 's4', 'k6'), pg_temp.notify('s4', 's4', 'k7'), pg_temp.notify('s5', 's5', 'k8');
update public.tenants set contract_end_date = pg_temp.today() - 400, grace_ends_on = pg_temp.today() - 300
 where id = pg_temp.id('P');
-- 익명화 전에 열어 둔 화면.
create temp table seen as select * from pg_temp.d('s4');
create temp table seen_other as select (pg_temp.d('s5')).version as version;
select pg_temp.expect('만료 익명화', (select members_anonymized from public.fn_anonymize_expired_b2b_members(
  pg_temp.id('P'), null, null, array[pg_temp.id('s4')])), 1::bigint);
select pg_temp.expect('익명화한 학생의 휴대폰과 생년월일이 없다',
  (pg_temp.d('s4')).phone is null and (pg_temp.d('s4')).birth_date is null, true);
select pg_temp.expect('익명화한 학생의 알림이 없다',
  (select count(*) from public.premium_notifications where student_id = pg_temp.id('s4')), 0::bigint);
select pg_temp.expect('대상이 아닌 학생의 지정 값은 남는다', (pg_temp.d('s5')).phone is not null, true);
select pg_temp.expect('익명화한 지정의 version 이 1 오른다', (pg_temp.d('s4')).version, (select version + 1 from seen));
select pg_temp.expect('대상이 아닌 학생의 version 은 그대로', (pg_temp.d('s5')).version, (select version from seen_other));
select pg_temp.expect_error('익명화 전에 읽은 화면의 저장',
  (select format('select public.fn_premium_update(%L, null, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L)', pg_temp.id('admin'),
    id, version, start_date, end_date, time_zone, phone, birth_date, contract_parent_id, under14_consent, parent_share_consent)
   from seen), 'WC194');
select pg_temp.expect_error('익명화 뒤에 새로 읽은 화면의 저장',
  (select format('select public.fn_premium_update(%L, null, %L, %L, %L, %L, %L, ''01033334444'', null, %L, %L, %L)', pg_temp.id('admin'),
    id, version, start_date, end_date, time_zone, contract_parent_id, under14_consent, parent_share_consent)
   from pg_temp.d('s4')), 'WC190');
select pg_temp.expect('지운 휴대폰과 생년월일이 되살아나지 않는다',
  (pg_temp.d('s4')).phone is null and (pg_temp.d('s4')).birth_date is null, true);
select pg_temp.expect('대상이 아닌 학생의 알림은 남는다',
  (select count(*) from public.premium_notifications where event_key = 'k8'), 1::bigint);

rollback;
