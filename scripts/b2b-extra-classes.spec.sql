-- =====================================================================
-- 학생 추가 반(student_extra_classes) SQL 스펙 (QA65)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/b2b-extra-classes.spec.sql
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

-- 주어진 SQL 이 want 로 실패하고 DETAIL 이 want_detail 인지 단언한다.
create function pg_temp.expect_detail(t text, p_sql text, want text, want_detail text) returns void
language plpgsql as $$
declare
  v_state text;
  v_detail text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_detail = pg_exception_detail;
    if v_state is distinct from want or v_detail is distinct from want_detail then
      raise exception '[FAIL] %: sqlstate %, detail %, want % / %', t, v_state, v_detail, want, want_detail;
    end if;
    raise notice '[PASS] % = % (%)', t, want, want_detail;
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
  insert into public.profiles (id, name, role, email, member_type, time_zone)
  values (v_id, p_email, 'user', p_email, 'student', 'Asia/Seoul')
  on conflict (id) do nothing;
  insert into public.student_profiles (profile_id, grade) values (v_id, '고1');
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid);
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values ('TXAAAAAA', 'tx-a', '서울', '사기업', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')), -- tz-literal-ok: 테스트 기관의 시간대
         ('TXBBBBBB', 'tx-b', '서울', '사기업', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into fx select 'ta', id from public.tenants where code = 'TXAAAAAA';
insert into fx select 'tb', id from public.tenants where code = 'TXBBBBBB';
insert into fx values
  ('s1', pg_temp.mk_user('tx-s1@t.local')), ('s2', pg_temp.mk_user('tx-s2@t.local')),
  ('s3', pg_temp.mk_user('tx-s3@t.local')), ('s4', pg_temp.mk_user('tx-s4@t.local')),
  ('s5', pg_temp.mk_user('tx-s5@t.local')), ('s6', pg_temp.mk_user('tx-s6@t.local')),
  ('actor', pg_temp.mk_user('tx-actor@t.local'));
create function pg_temp.fx(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

create function pg_temp.year() returns integer language sql as $$
  select school_year from public.tenants where code = 'TXAAAAAA'
$$;

create temp table cls (k text primary key, v uuid);
insert into cls values
  ('g1a', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), '고1', null, '1')),
  ('g1b', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), '고1', null, '2')),
  ('g2a', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), '고2', null, '1')),
  ('multi', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), null, null, 'M1')),
  ('multi2', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), null, null, 'M2'));
create function pg_temp.cls(p_k text) returns uuid language sql as $$ select v from cls where k = p_k $$;

-- 학적 직접 insert 헬퍼(학생 s 의 올해 주 학급)
create function pg_temp.enroll(p_student text, p_grade text, p_class text)
returns void language plpgsql as $$
begin
  insert into public.student_enrollments (tenant_id, student_id, school_year, grade, class_id, updated_by)
  values (pg_temp.fx('ta'), pg_temp.fx(p_student), pg_temp.year(), p_grade,
    case when p_class is not null then pg_temp.cls(p_class) end, pg_temp.fx('actor'));
end $$;

create function pg_temp.add_extra(p_student text, p_class text) returns boolean
language sql as $$
  select public.fn_extra_class_add(pg_temp.fx(p_student), pg_temp.cls(p_class), pg_temp.fx('actor'), pg_temp.fx('ta'))
$$;
create function pg_temp.n_extra(p_student text) returns bigint language sql as $$
  select count(*) from public.student_extra_classes where student_id = pg_temp.fx(p_student)
$$;
create function pg_temp.n_hist(p_student text, p_kind text) returns bigint language sql as $$
  select count(*) from public.enrollment_changes where student_id = pg_temp.fx(p_student) and kind = p_kind
$$;

select pg_temp.enroll('s1', '고1', 'g1a');

-- ---------------------------------------------------------------------
-- 추가: 두 번 눌러도 행 하나, 이력 하나
-- ---------------------------------------------------------------------
select pg_temp.expect_bool('추가 첫 호출은 changed true', pg_temp.add_extra('s1', 'g1b'), true);
select pg_temp.expect_bool('추가 두 번째 호출은 changed false', pg_temp.add_extra('s1', 'g1b'), false);
select pg_temp.expect_int('추가 두 번 해도 행은 하나', pg_temp.n_extra('s1'), 1);
select pg_temp.expect_int('추가 두 번 해도 extra_add 이력은 하나', pg_temp.n_hist('s1', 'extra_add'), 1);

-- ---------------------------------------------------------------------
-- 검증: 학년, 주 학급과 같은 반, 주 학급 없음
-- ---------------------------------------------------------------------
select pg_temp.enroll('s2', '고1', 'g1a');
select pg_temp.expect_error('다른 학년의 반은 추가 거부(WC117)',
  $$select pg_temp.add_extra('s2', 'g2a')$$, 'WC117');
select pg_temp.expect_bool('다학년 반은 추가 가능', pg_temp.add_extra('s2', 'multi'), true);
select pg_temp.expect_error('주 학급과 같은 반은 추가 거부(WC116)',
  $$select pg_temp.add_extra('s2', 'g1a')$$, 'WC116');
select pg_temp.enroll('s3', '고1', null);
select pg_temp.expect_error('미배정 학생은 추가 거부(WC115)',
  $$select pg_temp.add_extra('s3', 'g1b')$$, 'WC115');
insert into public.student_enrollments (tenant_id, student_id, school_year, grade, class_id, status, graduated_at)
  values (pg_temp.fx('ta'), pg_temp.fx('s4'), pg_temp.year(), '고1', pg_temp.cls('g1a'), 'graduated', now());
select pg_temp.expect_error('졸업한 학생은 추가 거부(WC115)',
  $$select pg_temp.add_extra('s4', 'g1b')$$, 'WC115');
select pg_temp.expect_error('올해 학적이 없는 학생은 추가 거부(WC081)',
  $$select pg_temp.add_extra('s5', 'g1b')$$, 'WC081');
select pg_temp.expect_int('거부된 추가는 행을 남기지 않는다',
  (select count(*) from public.student_extra_classes where student_id in (pg_temp.fx('s3'), pg_temp.fx('s4'), pg_temp.fx('s5'))), 0);

-- 다른 기관의 반은 학년이 같든 다르든 존재 자체를 알리지 않고 같은 WC081(404)로 막는다
insert into cls values
  ('b1', public.fn_class_ensure(pg_temp.fx('tb'), (select school_year from public.tenants where code = 'TXBBBBBB'), '고1', null, '1')),
  ('b2', public.fn_class_ensure(pg_temp.fx('tb'), (select school_year from public.tenants where code = 'TXBBBBBB'), '고2', null, '1'));
select pg_temp.expect_error('다른 기관의 같은 학년 반은 추가 거부(WC081)',
  $$select pg_temp.add_extra('s2', 'b1')$$, 'WC081');
select pg_temp.expect_error('다른 기관의 다른 학년 반은 추가 거부(WC081)',
  $$select pg_temp.add_extra('s2', 'b2')$$, 'WC081');
-- 같은 기관이어도 학생 학적과 다른 학년도의 반은 같은 WC081 로 막는다
insert into cls values
  ('old', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year() - 1, '고1', null, '1'));
select pg_temp.expect_error('같은 기관의 다른 학년도 반은 추가 거부(WC081)',
  $$select pg_temp.add_extra('s2', 'old')$$, 'WC081');
select pg_temp.expect_int('다른 기관이나 다른 학년도 반 추가는 행을 남기지 않는다',
  (select count(*) from public.student_extra_classes where class_id in (pg_temp.cls('b1'), pg_temp.cls('b2'), pg_temp.cls('old'))), 0);
select pg_temp.expect_int('다른 기관이나 다른 학년도 반 추가는 이력도 남기지 않는다',
  (select count(*) from public.enrollment_changes where to_class_id in (pg_temp.cls('b1'), pg_temp.cls('b2'), pg_temp.cls('old'))), 0);

-- ---------------------------------------------------------------------
-- 제거: 지울 때만 이력, 없으면 false
-- ---------------------------------------------------------------------
create function pg_temp.rm_extra(p_student text, p_class text) returns boolean
language sql as $$
  select public.fn_extra_class_remove(pg_temp.fx(p_student), pg_temp.cls(p_class), pg_temp.fx('actor'), pg_temp.fx('ta'))
$$;
select pg_temp.expect_bool('제거 첫 호출은 changed true', pg_temp.rm_extra('s2', 'multi'), true);
select pg_temp.expect_int('제거하면 행이 없다', pg_temp.n_extra('s2'), 0);
select pg_temp.expect_int('제거 이력 하나', pg_temp.n_hist('s2', 'extra_remove'), 1);
select pg_temp.expect_text('제거 이력은 지운 반을 from_class_id 에 둔다',
  (select (from_class_id = pg_temp.cls('multi'))::text || ':' || status from public.enrollment_changes
    where student_id = pg_temp.fx('s2') and kind = 'extra_remove'), 'true:applied');
select pg_temp.expect_bool('이미 없으면 changed false(오류 없음)', pg_temp.rm_extra('s2', 'multi'), false);
select pg_temp.expect_int('없는 것을 지워도 이력은 늘지 않는다', pg_temp.n_hist('s2', 'extra_remove'), 1);

-- ---------------------------------------------------------------------
-- 정리: 학년이 맞지 않게 바뀌면, 추가 반이 주 학급이 되면, 주 학급이 비거나 졸업하면 비운다
-- ---------------------------------------------------------------------
create function pg_temp.upd(p_student text, p_set text) returns void language plpgsql as $$
begin
  execute format('update public.student_enrollments set %s, updated_by = %L where student_id = %L and school_year = %s',
    p_set, pg_temp.fx('actor'), pg_temp.fx(p_student), pg_temp.year());
end $$;

-- 다학년 주 학급의 학생 학년이 바뀌면 학년이 맞지 않는 반만 빠진다
select pg_temp.enroll('s6', '고1', 'multi');
select pg_temp.expect_bool('s6 추가 1', pg_temp.add_extra('s6', 'g1b'), true);
select pg_temp.expect_bool('s6 추가 2(다학년)', pg_temp.add_extra('s6', 'multi2'), true);
select pg_temp.upd('s6', $$grade = '고2'$$);
select pg_temp.expect_text('학년이 바뀌면 맞지 않는 반만 빠지고 다학년 반은 남는다',
  (select string_agg(c.name, ',' order by c.name) from public.student_extra_classes x join public.classes c on c.id = x.class_id
    where x.student_id = pg_temp.fx('s6')), 'M2');
select pg_temp.expect_text('학년 때문에 빠진 반은 이력에 학년과 함께 남는다',
  (select count(*) || ':' || bool_and(from_class_id = pg_temp.cls('g1b'))::text || ':' || min(from_grade) || ':' || bool_and(reason is null)::text
     from public.enrollment_changes where student_id = pg_temp.fx('s6') and kind = 'extra_remove'), '1:true:고2:true');

-- 추가 반이 주 학급이 되면 그 추가 반은 빠진다
select pg_temp.expect_int('s1 은 추가 반 g1b 를 가졌다', pg_temp.n_extra('s1'), 1);
select pg_temp.upd('s1', format('class_id = %L', pg_temp.cls('g1b')));
select pg_temp.expect_int('추가 반이 주 학급이 되면 추가 반이 비워진다', pg_temp.n_extra('s1'), 0);
select pg_temp.expect_int('주 학급이 된 추가 반은 extra_remove 이력이 남는다', pg_temp.n_hist('s1', 'extra_remove'), 1);

-- 교사가 추가 반을 주 학급으로 바꿔 그 추가 반이 빠지면 이력에 요청자와 결정자, 결정 교사가 같은 값으로 남는다
insert into fx values ('tch', pg_temp.mk_user('tx-teacher@t.local')), ('s9', pg_temp.mk_user('tx-s9@t.local'));
insert into public.teachers (tenant_id, name, phone, role, login_id, profile_id)
  values (pg_temp.fx('ta'), '추가반교사', '01066660001', 'homeroom', 'TXAAAAAABCDEFG', pg_temp.fx('tch'));
select pg_temp.enroll('s9', '고1', 'g1a');
select pg_temp.expect_bool('s9 추가', pg_temp.add_extra('s9', 'g1b'), true);
update public.student_enrollments set class_id = pg_temp.cls('g1b'), updated_by = pg_temp.fx('tch')
 where student_id = pg_temp.fx('s9') and school_year = pg_temp.year();
select pg_temp.expect_text('교사가 추가 반을 주 학급으로 바꾸면 extra_remove 이력에 교사 주체가 남는다',
  (select (requested_by = pg_temp.fx('tch'))::text || ':' || (decided_by = pg_temp.fx('tch'))::text
          || ':' || (decided_teacher_id = (select id from public.teachers where profile_id = pg_temp.fx('tch')))::text
          || ':' || (proxy_session_id is null)::text
     from public.enrollment_changes where student_id = pg_temp.fx('s9') and kind = 'extra_remove'),
  'true:true:true:true');

-- 대행 세션 중 어드민이 바꾸면 이력에 대행 세션이 채워지고 결정 교사는 비어 있다(같은 fn_console_actor 호출)
insert into fx values ('padm', pg_temp.mk_user('tx-padm@t.local')), ('s20', pg_temp.mk_user('tx-s20@t.local'));
update public.profiles set role = 'admin' where id = pg_temp.fx('padm');
insert into public.admin_resources (key, group_title, label, sort_order, is_active)
  values ('teacherConsoleProxy', '서비스 관리', '교사 콘솔 대리 접속', 603, true)
  on conflict (key) do nothing;
insert into public.admin_members (profile_id, status) values (pg_temp.fx('padm'), 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
  values (pg_temp.fx('padm'), 'teacherConsoleProxy', 'edit');
create temp table psess as select public.fn_proxy_start(pg_temp.fx('padm'), pg_temp.fx('ta'), 'admin_absent') as id;
select pg_temp.enroll('s20', '고1', 'g1a');
select pg_temp.expect_bool('s20 추가', pg_temp.add_extra('s20', 'g1b'), true);
update public.student_enrollments set class_id = pg_temp.cls('g1b'), updated_by = pg_temp.fx('padm')
 where student_id = pg_temp.fx('s20') and school_year = pg_temp.year();
select pg_temp.expect_text('대행 중 추가 반을 주 학급으로 바꾸면 extra_remove 이력에 대행 세션이 남는다',
  (select (requested_by = pg_temp.fx('padm'))::text || ':' || (decided_by = pg_temp.fx('padm'))::text
          || ':' || (decided_teacher_id is null)::text
          || ':' || (proxy_session_id = (select id from psess))::text
     from public.enrollment_changes where student_id = pg_temp.fx('s20') and kind = 'extra_remove'),
  'true:true:true:true');

-- 주 학급이 비면 모두 빠진다
select pg_temp.expect_bool('s2 추가 1', pg_temp.add_extra('s2', 'multi'), true);
select pg_temp.expect_bool('s2 추가 2', pg_temp.add_extra('s2', 'multi2'), true);
select pg_temp.upd('s2', 'class_id = null');
select pg_temp.expect_int('주 학급이 비면 추가 반이 모두 빠진다', pg_temp.n_extra('s2'), 0);
select pg_temp.expect_int('빠진 반마다 이력이 하나씩(이전 제거 1 + 2)', pg_temp.n_hist('s2', 'extra_remove'), 3);

-- 졸업하면 모두 빠진다
insert into public.student_enrollments (tenant_id, student_id, school_year, grade, class_id, updated_by)
  values (pg_temp.fx('ta'), pg_temp.fx('s5'), pg_temp.year(), '고1', pg_temp.cls('g1a'), pg_temp.fx('actor'));
select pg_temp.expect_bool('s5 추가', pg_temp.add_extra('s5', 'multi'), true);
select pg_temp.upd('s5', 'status = ''graduated'', graduated_at = now()');
select pg_temp.expect_int('졸업하면 추가 반이 모두 빠진다', pg_temp.n_extra('s5'), 0);
select pg_temp.expect_int('졸업으로 빠진 반의 이력', pg_temp.n_hist('s5', 'extra_remove'), 1);

-- ---------------------------------------------------------------------
-- 소속 변경과 소속 해제: 학적 행이 지워지면서 추가 반도 함께 사라진다
-- ---------------------------------------------------------------------
insert into fx values ('s7', pg_temp.mk_user('tx-s7@t.local')), ('s8', pg_temp.mk_user('tx-s8@t.local'));
update public.profiles set tenant_id = pg_temp.fx('ta') where id in (pg_temp.fx('s7'), pg_temp.fx('s8'));
select pg_temp.enroll('s7', '고1', 'g1a');
select pg_temp.enroll('s8', '고1', 'g1a');
select pg_temp.expect_bool('s7 추가', pg_temp.add_extra('s7', 'multi'), true);
select pg_temp.expect_bool('s8 추가', pg_temp.add_extra('s8', 'multi'), true);
select pg_temp.expect_int('s7 은 추가 반 하나', pg_temp.n_extra('s7'), 1);

select public.fn_admin_move_student_tenant(pg_temp.fx('actor'), pg_temp.fx('s7'), pg_temp.fx('tb'), '고2', null, '3반', 7::smallint);
select pg_temp.expect_int('기관을 옮기면 추가 반이 없다', pg_temp.n_extra('s7'), 0);

-- 소속 해제는 members 편집 권한이 있는 어드민 로그인으로만 부를 수 있다.
insert into fx values ('adm', pg_temp.mk_user('tx-adm@t.local'));
insert into public.admin_resources (key, group_title, label, sort_order, is_active)
  values ('members', '회원 관리', '회원 관리', 100, true)
  on conflict (key) do nothing;
insert into public.admin_members (profile_id, status) values (pg_temp.fx('adm'), 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
  values (pg_temp.fx('adm'), 'members', 'edit');
select set_config('request.jwt.claims',
  json_build_object('sub', pg_temp.fx('adm'), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', pg_temp.fx('adm')::text, true);
select public.fn_admin_set_profile_tenant(pg_temp.fx('s8'), null);
select set_config('request.jwt.claims', '', true);
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_int('소속을 해제하면 추가 반이 없다', pg_temp.n_extra('s8'), 0);

-- ---------------------------------------------------------------------
-- 반 삭제: 추가 반만 가진 반도 지울 수 없다
-- ---------------------------------------------------------------------
select pg_temp.expect_int('multi2 는 s6 의 추가 반이다(주 학급으로 가진 학생은 없다)',
  (select count(*) from public.student_extra_classes where class_id = pg_temp.cls('multi2')), 1);
select pg_temp.expect_int('주 학급 학적이 없는 반이다',
  (select count(*) from public.student_enrollments where class_id = pg_temp.cls('multi2')), 0);
select pg_temp.expect_int('추가 반만 가진 반은 삭제가 막혀 빈 결과를 돌려준다',
  (select count(*) from public.fn_class_delete(pg_temp.cls('multi2'), pg_temp.fx('ta'))), 0);
select pg_temp.expect_int('막힌 반은 그대로 남는다',
  (select count(*) from public.classes where id = pg_temp.cls('multi2')), 1);
select pg_temp.expect_bool('추가 반을 모두 빼면 같은 반이 지워진다',
  pg_temp.rm_extra('s6', 'multi2'), true);
select pg_temp.expect_int('빈 반은 삭제된다',
  (select count(*) from public.fn_class_delete(pg_temp.cls('multi2'), pg_temp.fx('ta'))), 1);

-- ---------------------------------------------------------------------
-- 그룹 삭제: WC086 의 재학생 수는 주 학급이나 추가 반이 그룹에 있는 학생을 한 번씩만 센다
-- ---------------------------------------------------------------------
insert into public.class_groups (tenant_id, name) values (pg_temp.fx('ta'), 'XG');
create temp table grp as select id from public.class_groups where tenant_id = pg_temp.fx('ta') and name = 'XG';
insert into cls values
  ('gm', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), null, (select id from grp), 'GM')),
  ('gn', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), null, (select id from grp), 'GN'));
-- s1: 주 학급 GM 과 추가 반 GN 이 모두 그룹 안(한 명으로 센다), s6: 추가 반 GN 만 그룹 안
select pg_temp.upd('s1', format('class_id = %L', pg_temp.cls('gm')));
select pg_temp.expect_bool('s1 추가 반 GN', pg_temp.add_extra('s1', 'gn'), true);
select pg_temp.expect_bool('s6 추가 반 GN', pg_temp.add_extra('s6', 'gn'), true);
select pg_temp.expect_detail('그룹 삭제는 주 학급과 추가 반의 학생을 한 번씩 세어 WC086 으로 막는다',
  format('select public.fn_group_soft_delete(%L, %L, %L)', (select id from grp), pg_temp.fx('actor'), pg_temp.fx('ta')),
  'WC086', '2');
select pg_temp.expect_bool('s6 의 추가 반 GN 을 뺀다', pg_temp.rm_extra('s6', 'gn'), true);
select pg_temp.expect_detail('추가 반 학생이 빠지면 주 학급의 s1 한 명만 센다',
  format('select public.fn_group_soft_delete(%L, %L, %L)', (select id from grp), pg_temp.fx('actor'), pg_temp.fx('ta')),
  'WC086', '1');

-- ---------------------------------------------------------------------
-- RLS: 학생은 추가 반 이력을 읽지 못하고, 테이블은 anon, authenticated 가 건드리지 못한다
-- ---------------------------------------------------------------------
insert into public.enrollment_changes (tenant_id, student_id, school_year, kind, status)
  values (pg_temp.fx('ta'), pg_temp.fx('s1'), pg_temp.year(), 'admin_direct', 'applied');
select pg_temp.expect_int('기준: s1 의 extra 이력은 서버 쪽에 있다',
  (select count(*) from public.enrollment_changes where student_id = pg_temp.fx('s1') and kind like 'extra\_%'), 3);
grant execute on function pg_temp.expect_error(text, text, text) to anon, authenticated;
grant execute on function pg_temp.expect_int(text, bigint, bigint) to authenticated;
select set_config('request.jwt.claim.sub', pg_temp.fx('s1')::text, true);
set local role authenticated;
select pg_temp.expect_int('학생 s1 은 extra_add, extra_remove 이력을 읽지 못한다',
  (select count(*) from public.enrollment_changes where kind like 'extra\_%'), 0);
select pg_temp.expect_int('학생 s1 은 다른 kind 의 본인 이력은 그대로 읽는다',
  (select count(*) from public.enrollment_changes where kind = 'admin_direct'), 1);
select pg_temp.expect_error('authenticated 는 추가 반 테이블을 읽지 못한다',
  $$select count(*) from public.student_extra_classes$$, '42501');
select pg_temp.expect_error('authenticated 는 추가 반 테이블에 쓰지 못한다',
  $$insert into public.student_extra_classes (tenant_id, student_id, school_year, class_id, created_by)
    select tenant_id, student_id, school_year, class_id, student_id from public.student_extra_classes limit 1$$, '42501');
reset role;
set local role anon;
select pg_temp.expect_error('anon 은 추가 반 테이블을 읽지 못한다',
  $$select count(*) from public.student_extra_classes$$, '42501');
reset role;
select pg_temp.expect_text('service_role 에는 모든 권한, 추가 반 함수 실행도 service_role 만',
  has_table_privilege('service_role', 'public.student_extra_classes', 'select,insert,update,delete')::text
  || ':' || has_function_privilege('authenticated', 'public.fn_extra_class_add(uuid, uuid, uuid, uuid)', 'execute')::text
  || ':' || has_function_privilege('anon', 'public.fn_extra_class_remove(uuid, uuid, uuid, uuid)', 'execute')::text
  || ':' || has_function_privilege('service_role', 'public.fn_extra_class_add(uuid, uuid, uuid, uuid)', 'execute')::text,
  'true:false:false:true');

-- ---------------------------------------------------------------------
-- 학년도 넘기기: 진급한 학생의 새 학년도 학적에는 추가 반이 없고 지난 학년도 추가 반은 그대로 남는다
-- fn_school_year_rollover 는 진급 학생의 새 학년도 학적 행을 주 학급 없이 새로 insert 하고(추가 반을 옮기지 않는다),
-- 지난 학년도 행은 건드리지 않는다. 졸업 학생은 지난 학년도 행의 status 가 바뀌어 정리 트리거가 추가 반을 비운다.
-- 마지막에 두는 것은 이 호출이 기관의 올해 학년도를 바꿔 pg_temp.year() 를 쓰는 앞 단언을 깨기 때문이다.
-- ---------------------------------------------------------------------
create temp table y0 as select pg_temp.year() as y;
insert into cls values ('g3a', public.fn_class_ensure(pg_temp.fx('ta'), pg_temp.year(), '고3', null, '1'));
insert into fx values ('s10', pg_temp.mk_user('tx-s10@t.local')), ('s11', pg_temp.mk_user('tx-s11@t.local'));
select pg_temp.enroll('s10', '고1', 'g1a');
select pg_temp.enroll('s11', '고3', 'g3a');
select pg_temp.expect_bool('s10 추가(진급할 학생)', pg_temp.add_extra('s10', 'g1b'), true);
select pg_temp.expect_bool('s11 추가(졸업할 학생)', pg_temp.add_extra('s11', 'multi'), true);
select public.fn_school_year_rollover(pg_temp.fx('ta'), (select y + 1 from y0), '[]', pg_temp.fx('actor'));
select pg_temp.expect_int('진급한 s10 의 새 학년도 학적이 생겼다',
  (select count(*) from public.student_enrollments
    where student_id = pg_temp.fx('s10') and school_year = (select y + 1 from y0) and grade = '고2' and class_id is null), 1);
select pg_temp.expect_int('진급한 s10 의 새 학년도에는 추가 반이 없다',
  (select count(*) from public.student_extra_classes
    where student_id = pg_temp.fx('s10') and school_year = (select y + 1 from y0)), 0);
select pg_temp.expect_int('진급한 s10 의 지난 학년도 추가 반은 그대로 남는다',
  (select count(*) from public.student_extra_classes
    where student_id = pg_temp.fx('s10') and school_year = (select y from y0)), 1);
select pg_temp.expect_int('졸업한 s11 의 지난 학년도 추가 반은 비워진다',
  (select count(*) from public.student_extra_classes where student_id = pg_temp.fx('s11')), 0);
select pg_temp.expect_text('졸업으로 비워진 반의 이력은 넘기기를 부른 주체의 requested_by 로 남는다',
  (select count(*) || ':' || bool_and(requested_by = pg_temp.fx('actor'))::text
     from public.enrollment_changes where student_id = pg_temp.fx('s11') and kind = 'extra_remove'), '1:true');

rollback;
