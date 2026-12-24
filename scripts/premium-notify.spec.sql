-- =====================================================================
-- 프리미엄 알림 행과 담당이 바뀌는 길 (U2, ADM-007, NOTI-004)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/premium-notify.spec.sql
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
-- 담당 컨설턴트는 fn_premium_is_assigned 처럼 계정이 있는 활성 homeroom 이다.
create function pg_temp.mk_teacher(p_k text, p_login text, p_phone text, p_role text default 'homeroom') returns void
language plpgsql as $$
declare
  v uuid := pg_temp.mk_user('pa-' || p_k || '@test.local', null);
begin
  with t as (
    insert into public.teachers (tenant_id, name, phone, role, profile_id, login_id)
    values (pg_temp.id('P'), p_k, p_phone, p_role, v, p_login) returning id
  )
  insert into fx select p_k, t.id from t;
end $$;
create function pg_temp.assign(p_teacher text, p_class text) returns void language sql as $$
  insert into public.teacher_class_assignments (teacher_id, tenant_id, class_id)
  values (pg_temp.id(p_teacher), pg_temp.id('P'), pg_temp.id(p_class))
$$;
select pg_temp.mk_teacher('con1', 'PAPPPPPPAAAAAA', '01000000001');
select pg_temp.assign('con1', 'C1');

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

create function pg_temp.notes(p_id text, p_student text default 's1') returns text
language sql as $$
  select coalesce(string_agg(f.k, ',' order by f.k), '')
    from public.premium_notifications n join fx f on f.v = n.recipient_id and f.k in ('s1', 's2', 'mom', 'dad')
   where n.notification_id = p_id and n.student_id = pg_temp.id(p_student)
$$;
create function pg_temp.n13() returns bigint language sql as $$
  select count(*) from public.premium_notifications where notification_id = 'N-13'
$$;
create function pg_temp.edit(p_class text, p_number smallint default 1, p_year integer default null, p_student text default 's1',
                             p_tenant text default 'P', p_version integer default null) returns integer
language sql as $$
  select version from public.fn_enrollment_update(pg_temp.id(p_student),
    coalesce(p_version, (select e.version from public.student_enrollments e
       where e.student_id = pg_temp.id(p_student) and e.tenant_id = pg_temp.id(p_tenant)
         and e.school_year = coalesce(p_year, 2026)), 1),
    '고1', pg_temp.id(p_class), p_number, 'admin_direct', 'correction', p_year, pg_temp.id('admin'), pg_temp.id(p_tenant))
$$;

grant execute on function pg_temp.expect(text, anyelement, anyelement) to authenticated;

select pg_temp.mk_student('s1', 'S', '고1', null, '1', 3::smallint);
select pg_temp.link('s1');
select pg_temp.mk_student('s2', 'S', '고1', null, '1', 4::smallint);

-- =====================================================================
-- N-01 지정
-- =====================================================================
select pg_temp.designate('s1', p_parent => 'mom');
select pg_temp.expect('지정하면 학생과 계약 학부모에게 N-01', pg_temp.notes('N-01'), 'mom,s1');
select pg_temp.expect('사건 키는 알림, 받는 사람, 지정 기록',
  (select event_key = 'N-01:' || pg_temp.id('s1') || ':' || (pg_temp.d('s1')).id
          and designation_id = (pg_temp.d('s1')).id and btrim(content) <> ''
     from public.premium_notifications where notification_id = 'N-01' and recipient_id = pg_temp.id('s1')), true);

select pg_temp.expect('N-01 문구',
  (select string_agg(distinct content, '|') from public.premium_notifications where notification_id = 'N-01'),
  'pa-s1@test.local 학생이 위닝에듀 프리미엄 회원으로 지정되었습니다.');

-- =====================================================================
-- 행을 쓰는 함수
-- =====================================================================
create function pg_temp.notify(p_recipient text, p_student text default 's1') returns uuid language sql as $$
  select public.fn_premium_notify('N-06', 'evt-1', pg_temp.id(p_student), pg_temp.id(p_recipient), '자료')
$$;
select pg_temp.expect('새 사건 키는 행 id 를 돌려준다', pg_temp.notify('s1') is not null, true);
select pg_temp.expect('같은 사건 키는 null', pg_temp.notify('s1') is null, true);
select pg_temp.expect('행은 하나', pg_temp.notes('N-06'), 's1');
select pg_temp.expect('받는 사람이 다르면 다른 행', pg_temp.notify('mom') is not null, true);
select pg_temp.expect('지정된 적 없는 학생은 쓰지 않는다', pg_temp.notify('s2', 's2') is null, true);
select pg_temp.expect('지정된 적 없는 학생의 행 없음', pg_temp.notes('N-06', 's2'), '');

update public.profiles set is_active = false where id = pg_temp.id('mom');
select pg_temp.expect('탈퇴한 받는 사람에게는 쓰지 않는다',
  public.fn_premium_notify('N-06', 'evt-2', pg_temp.id('s1'), pg_temp.id('mom'), '자료') is null, true);
update public.profiles set is_active = true where id = pg_temp.id('mom');
update public.profiles set is_active = false where id = pg_temp.id('s1');
select pg_temp.expect('탈퇴한 학생에 관해서는 쓰지 않는다',
  public.fn_premium_notify('N-06', 'evt-3', pg_temp.id('s1'), pg_temp.id('mom'), '자료') is null, true);
update public.profiles set is_active = true where id = pg_temp.id('s1');

-- =====================================================================
-- N-13 담당 변경 (ADM-007)
-- =====================================================================
select pg_temp.edit('C1', 7::smallint);
select pg_temp.expect('같은 반으로 저장하면 N-13 없음', pg_temp.n13(), 0::bigint);

create temp table seen as select version from public.student_enrollments
 where student_id = pg_temp.id('s1') and tenant_id = pg_temp.id('P');
select pg_temp.edit('C2');
select pg_temp.expect('반이 바뀌면 학생과 계약 학부모에게 N-13', pg_temp.notes('N-13'), 'mom,s1');
select pg_temp.expect('N-13 사건은 적용된 학적 수정 행',
  (select count(*) from public.premium_notifications n
     join public.enrollment_changes c on n.event_key = 'N-13:' || n.recipient_id || ':' || c.id
    where c.student_id = pg_temp.id('s1') and c.status = 'applied' and c.to_class_id = pg_temp.id('C2')), 2::bigint);
select pg_temp.expect_error('같은 요청을 다시 보내면 거절',
  format('select pg_temp.edit(''C2'', p_version => %s)', (select version from seen)), 'WC078');
select pg_temp.expect('N-13 은 한 번만', pg_temp.n13(), 2::bigint);

select pg_temp.expect('N-13 문구',
  (select string_agg(distinct content, '|') from public.premium_notifications where notification_id = 'N-13'),
  'pa-s1@test.local 학생의 담당 컨설턴트가 변경되었습니다.');

update public.premium_designations set parent_share_consent = false where student_id = pg_temp.id('s1');
select pg_temp.edit('C1');
select pg_temp.expect('선택 동의가 없어도 계약 학부모에게 간다', pg_temp.n13(), 4::bigint);
update public.premium_designations set parent_share_consent = true where student_id = pg_temp.id('s1');
update public.parent_child_links set status = 'pending' where student_id = pg_temp.id('s1');
select pg_temp.edit('C2');
select pg_temp.expect('연결이 승인 상태가 아니면 학부모에게는 안 간다', pg_temp.n13(), 5::bigint);
select pg_temp.approve('mom', 's1');

insert into public.classes (tenant_id, school_year, grade, name) values
  (pg_temp.id('P'), 2027, null, 'N1'), (pg_temp.id('P'), 2027, null, 'N2');
insert into fx select name, id from public.classes where tenant_id = pg_temp.id('P') and school_year = 2027;
select pg_temp.edit('N1', p_year => 2027);
select pg_temp.edit('N2', p_year => 2027);
select pg_temp.expect('다음 학년도 행은 N-13 없음', pg_temp.n13(), 5::bigint);
select pg_temp.edit('C1', p_year => 2026);
select pg_temp.expect('올해를 적어 보내도 N-13', pg_temp.n13(), 7::bigint);

select pg_temp.edit(null);
select pg_temp.expect('반을 비우면 N-13 없음', pg_temp.n13(), 7::bigint);

select pg_temp.edit('S1', p_student => 's2', p_tenant => 'S', p_number => 9::smallint);
select pg_temp.expect('다른 기관의 학적 수정은 N-13 없음', pg_temp.n13(), 7::bigint);

-- 담당 컨설턴트가 같은 반끼리 옮기면 가족에게 바뀐 것이 없다.
insert into public.classes (tenant_id, school_year, grade, name)
select pg_temp.id('P'), 2026, null, x from unnest(array['C3', 'C4', 'C5', 'C6', 'C7']) x;
insert into fx select name, id from public.classes where tenant_id = pg_temp.id('P') and name in ('C3', 'C4', 'C5', 'C6', 'C7');
select pg_temp.mk_teacher('con2', 'PAPPPPPPBBBBBB', '01000000002');
select pg_temp.mk_teacher('off', 'PAPPPPPPCCCCCC', '01000000003');
select pg_temp.mk_teacher('boss', 'PAPPPPPPDDDDDD', '01000000004', 'school_admin');
select pg_temp.assign('con1', 'C3');
select pg_temp.assign('con2', 'C4');
select pg_temp.assign('off', 'C5');
select pg_temp.assign('boss', 'C7');
update public.teachers set status = 'inactive' where id = pg_temp.id('off');

select pg_temp.edit('C1');
select pg_temp.expect('반이 없다가 생기면 N-13', pg_temp.n13(), 9::bigint);
select pg_temp.edit('C3');
select pg_temp.expect('담당이 같은 반으로 옮기면 N-13 없음', pg_temp.n13(), 9::bigint);
select pg_temp.edit('C4');
select pg_temp.expect('담당이 다른 반으로 옮기면 N-13', pg_temp.n13(), 11::bigint);
select pg_temp.edit('C5');
select pg_temp.expect('담당 없는 반으로 옮기면 N-13', pg_temp.n13(), 13::bigint);
select pg_temp.edit('C7');
select pg_temp.expect('비활성 교사와 학교 관리자의 반은 담당이 없어 N-13 없음', pg_temp.n13(), 13::bigint);
select pg_temp.edit(null);
select pg_temp.edit('C6');
select pg_temp.expect('반이 없다가 생기면 담당이 없어도 N-13', pg_temp.n13(), 15::bigint);

select pg_temp.expect('알림 행을 쓰는 DB 함수는 지정, 학적 수정, 자료 등록, 상담 요청뿐 (명단 반영, 학년도 넘김 없음)',
  (select string_agg(proname, ',' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%fn_premium_notify(%'),
  'fn_enrollment_update,fn_premium_add_material,fn_premium_designate,fn_premium_request_consult');

-- =====================================================================
-- 반 변경 신청 거절
-- =====================================================================
select pg_temp.act_as('s1');
select pg_temp.expect_error('프리미엄 기관 학생의 신청은 거절',
  'select public.fn_request_enrollment_change(null, null, ''C1'', null)', 'WC198');
set local role authenticated;
select pg_temp.expect_error('학생 토큰으로 직접 불러도 거절',
  'select public.fn_request_enrollment_change(null, null, null, 2::smallint)', 'WC198');
reset role;
select pg_temp.expect('대기 행 없음',
  (select count(*) from public.enrollment_changes where student_id = pg_temp.id('s1') and kind = 'request'), 0::bigint);
select pg_temp.act_as('s2');
set local role authenticated;
select pg_temp.expect('다른 기관 학생은 신청된다', public.fn_request_enrollment_change(null, null, null, 2::smallint) is not null, true);
reset role;
select set_config('request.jwt.claims', '', true);

-- =====================================================================
-- 권한
-- =====================================================================
set local role anon;
select pg_temp.expect_error('anon 은 알림 함수를 못 부른다',
  'select public.fn_premium_notify(''N-06'', ''x'', null, null, ''x'')', '42501');
reset role;
set local role authenticated;
select pg_temp.expect_error('authenticated 는 알림 함수를 못 부른다',
  'select public.fn_premium_notify(''N-06'', ''x'', null, null, ''x'')', '42501');
reset role;
select pg_temp.expect('search_path 고정',
  (select proconfig::text like '%search_path=public, pg_temp%' from pg_proc where proname = 'fn_premium_notify'), true);

rollback;
