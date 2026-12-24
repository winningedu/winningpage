-- =====================================================================
-- 프리미엄 자료, 학생 계정 진입, 상담 요청을 쓰는 함수
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/premium-write.spec.sql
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
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values
  ('PWPPPPPP', 'pw-premium', '서울', '학원', 'B', 'Asia/Kathmandu', 2026),
  ('PWQQQQQQ', 'pw-premium2', '서울', '학원', 'B', 'Asia/Kathmandu', 2026),
  ('PWSSSSSS', 'pw-school', '서울', '학교', 'B', 'Asia/Kathmandu', 2026);
update public.tenants set product_kind = '프리미엄' where code in ('PWPPPPPP', 'PWQQQQQQ');
insert into fx select x.k, t.id from (values ('P','PWPPPPPP'),('Q','PWQQQQQQ'),('S','PWSSSSSS')) x(k, code)
  join public.tenants t on t.code = x.code;
insert into public.classes (tenant_id, school_year, name) values
  (pg_temp.id('P'), 2026, 'C1'), (pg_temp.id('P'), 2026, 'C2'), (pg_temp.id('P'), 2026, 'C3'), (pg_temp.id('Q'), 2026, 'Q1');
insert into fx select c.name, c.id from public.classes c where c.tenant_id in (pg_temp.id('P'), pg_temp.id('Q'));

-- 선생님 계정. 컨설턴트(C1), 다른 컨설턴트(C2), 반까지 배정한 학교 관리자(C3).
create function pg_temp.mk_teacher(p_k text, p_tenant text, p_role text, p_login text, p_classes text[]) returns void
language plpgsql as $$
declare
  v_profile uuid := pg_temp.mk_user('pw-' || p_k || '@test.local', 'teacher');
  v_id uuid;
begin
  insert into fx values (p_k, v_profile);
  insert into public.teachers (tenant_id, name, phone, role, login_id, profile_id)
  values (pg_temp.id(p_tenant), p_k, '0100000000' || translate(right(p_login, 1), 'ABC', '123'), p_role, p_login, v_profile) returning id into v_id;
  insert into fx values (p_k || '.id', v_id);
  insert into public.teacher_class_assignments (teacher_id, tenant_id, class_id)
  select v_id, pg_temp.id(p_tenant), pg_temp.id(c) from unnest(p_classes) c;
end $$;
select pg_temp.mk_teacher('con', 'P', 'homeroom', 'PWPPPPPPAAAAAA', array['C1']);
select pg_temp.mk_teacher('con2', 'P', 'homeroom', 'PWPPPPPPBBBBBB', array['C2']);
select pg_temp.mk_teacher('head', 'P', 'school_admin', 'PWPPPPPPCCCCCC', array['C3']);

-- 본사 관리자: 지정 메뉴 권한 있음, 권한 없음, 정지, 콘솔 대행 중.
insert into public.admin_resources (key, group_title, label) values
  ('premiumDesignations', '프리미엄', '프리미엄 지정'), ('teacherConsoleProxy', '회원', '콘솔 대행') on conflict (key) do nothing;
create function pg_temp.mk_admin(p_k text, p_status text, p_resource text default null) returns void
language plpgsql as $$
declare
  v uuid := pg_temp.mk_user('pw-' || p_k || '@test.local', null);
begin
  insert into fx values (p_k, v);
  update public.profiles set role = 'admin' where id = v;
  insert into public.admin_members (profile_id, status) values (v, p_status);
  if p_resource is not null then
    insert into public.admin_member_permissions (profile_id, resource_key, level) values (v, p_resource, 'edit');
  end if;
end $$;
select pg_temp.mk_admin('admin', 'active', 'premiumDesignations');
select pg_temp.mk_admin('noperm', 'active');
select pg_temp.mk_admin('gone', 'suspended', 'premiumDesignations');
select pg_temp.mk_admin('proxy', 'active', 'teacherConsoleProxy');
insert into public.proxy_sessions (admin_profile_id, tenant_id, reason, started_at, expires_at)
values (pg_temp.id('proxy'), pg_temp.id('P'), 'roster_proxy', now(), now() + interval '8 hours');
-- 대행 세션이 관리자 권한과 겹치지 않게, 대행 중인 사람은 admin_members 밖의 진입 검사에만 쓴다.

create function pg_temp.today() returns date
language sql as $$ select public.fn_local_date(now(), 'Asia/Kathmandu') $$;

create function pg_temp.mk_student(p_k text, p_tenant text default 'S') returns void
language plpgsql as $$
declare
  v uuid := pg_temp.mk_user('pw-' || p_k || '@test.local');
begin
  insert into fx values (p_k, v);
  insert into public.student_profiles (profile_id, grade) values (v, '고1') on conflict (profile_id) do update set grade = '고1';
  update public.profiles set tenant_id = pg_temp.id(p_tenant), name = p_k || '학생' where id = v;
  perform public.fn_enrollment_join(v, pg_temp.id(p_tenant), '고1', null, null, null);
end $$;
create function pg_temp.mk_parent(p_k text, p_student text) returns void
language plpgsql as $$
begin
  if not exists (select 1 from fx where k = p_k) then
    insert into fx values (p_k, pg_temp.mk_user('pw-' || p_k || '@test.local', 'parent'));
  end if;
  insert into public.parent_child_links (parent_id, student_id, status) values (pg_temp.id(p_k), pg_temp.id(p_student), 'approved');
end $$;
create function pg_temp.designate(p_k text, p_parent text default null, p_share boolean default true,
                                  p_class text default 'C1', p_tenant text default 'P') returns uuid
language sql as $$
  select public.fn_premium_designate(pg_temp.id('admin'), '203.0.113.7', pg_temp.id(p_k), pg_temp.id(p_tenant), pg_temp.id(p_class),
    '고1', pg_temp.today() - 1, pg_temp.today() + 30, 'Asia/Kathmandu', '01011112222', null, pg_temp.id(p_parent), false, p_share)
$$;
create function pg_temp.d(p_k text) returns public.premium_designations
language sql as $$
  select * from public.premium_designations where student_id = pg_temp.id(p_k) order by (released_at is null) desc, released_at desc limit 1
$$;
create function pg_temp.release(p_k text) returns void language sql as $$
  select public.fn_premium_release(pg_temp.id('admin'), '203.0.113.7', (pg_temp.d(p_k)).id, (pg_temp.d(p_k)).version)
$$;
-- 사건 하나의 알림을 받은 사람.
create function pg_temp.notified(p_event uuid) returns text
language sql as $$
  select coalesce(string_agg(f.k, ',' order by f.k), '')
    from public.premium_notifications n join fx f on f.v = n.recipient_id and f.k not like '%.id'
   where n.event_key like '%:' || p_event
$$;

-- ---------- 자료 등록 ----------
select pg_temp.mk_student('s1');
select pg_temp.mk_student('s2');
select pg_temp.mk_student('far');
select pg_temp.mk_student('never');
select pg_temp.mk_parent('mom', 's1');
select pg_temp.designate('s1', 'mom');
select pg_temp.mk_parent('shy', 's2');
select pg_temp.designate('s2', 'shy', false);
select pg_temp.designate('far', null, true, 'C2');
select pg_temp.mk_student('hs');
select pg_temp.designate('hs', null, true, 'C3');
create function pg_temp.mk_round(p_k text, p_student text, p_status text default '등록', p_round integer default 1) returns void
language sql as $$
  with r as (
    insert into public.premium_rounds (student_id, school_year, item, round, status)
    values (pg_temp.id(p_student), 2026, '수학', p_round, p_status) returning id
  )
  insert into fx select p_k, id from r
$$;
select pg_temp.mk_round('r.' || s, s) from unnest(array['s1', 's2', 'far', 'never', 'hs']) s;
select pg_temp.mk_round('r.released', 's1', '해제', 2);

create temp table got (k text primary key, material_id uuid, created boolean, notification_ids uuid[]);
-- p_round 가 'auto' 이면 안내문은 비우고 정기와 옵션은 그 학생의 회차를 쓴다.
create function pg_temp.add_sql(p_actor text, p_student text, p_path text, p_kind text default '정기', p_item text default '수학',
                                p_round text default 'auto') returns text
language sql as $$
  select format('select * from public.fn_premium_add_material(%L, %L, %L, %L, %L, %L, %L, %L, 10, %L)',
    pg_temp.id(p_actor), '203.0.113.7', pg_temp.id(p_student), p_kind,
    case when p_round <> 'auto' then pg_temp.id(p_round) when p_kind <> '안내문' then pg_temp.id('r.' || p_student) end,
    p_item, '비밀파일이름.pdf', p_path, 'pdf')
$$;
create function pg_temp.add(p_k text, p_actor text, p_student text, p_path text, p_kind text default '정기', p_item text default '수학')
returns void language plpgsql as $$
begin
  execute format('insert into got select %L, m.* from (%s) m', p_k, pg_temp.add_sql(p_actor, p_student, p_path, p_kind, p_item));
end $$;
create function pg_temp.g(p_k text) returns got language sql as $$ select * from got where k = p_k $$;
create function pg_temp.logs(p_student text, p_action text) returns bigint language sql as $$
  select count(*) from public.admin_access_logs where target_id = pg_temp.id(p_student) and action = p_action
$$;

select pg_temp.add('guide', 'con', 's1', 'm/guide', '안내문', '국어');
select pg_temp.expect('새 자료', (pg_temp.g('guide')).created, true);
select pg_temp.expect('새 알림 행 id 수', cardinality((pg_temp.g('guide')).notification_ids), 2);
select pg_temp.expect('안내문 알림 받는 사람', pg_temp.notified((pg_temp.g('guide')).material_id), 'mom,s1');
select pg_temp.expect('돌려준 id 가 그 알림 행', (select count(*) from public.premium_notifications
  where id = any((pg_temp.g('guide')).notification_ids) and notification_id = 'N-04'
    and content = 's1학생 학생의 국어 안내문이 등록되었습니다.'), 2::bigint);
select pg_temp.expect('올린 사람과 저장 값', (select uploaded_by = pg_temp.id('con') and kind = '안내문' and item = '국어'
  and file_name = '비밀파일이름.pdf' and size_bytes = 10 and format = 'pdf' from public.premium_materials
  where id = (pg_temp.g('guide')).material_id), true);
select pg_temp.expect('컨설턴트 감사 로그', (select concat_ws(',', actor_kind, actor_login_id, teacher_id = pg_temp.id('con.id'),
  profile_id = pg_temp.id('con'), tenant_id = pg_temp.id('P'), meta->>'material_id' = (pg_temp.g('guide')).material_id::text,
  meta->'before' = 'null'::jsonb, meta->'after'->>'kind', meta->>'ip')
  from public.admin_access_logs where target_id = pg_temp.id('s1') and action = 'premium_material_upload'),
  'teacher,PWPPPPPPAAAAAA,t,t,t,t,t,안내문,203.0.113.7');
select pg_temp.expect('로그에 파일 이름과 휴대폰이 없다', (select count(*) from public.admin_access_logs
  where meta::text like '%비밀파일이름%' or meta::text like '%01011112222%'), 0::bigint);

select pg_temp.add('again', 'con', 's1', 'm/guide', '안내문', '국어');
select pg_temp.expect('같은 경로 재등록은 같은 자료', (pg_temp.g('again')).material_id, (pg_temp.g('guide')).material_id);
select pg_temp.expect('재등록은 새로 만들지 않는다', (pg_temp.g('again')).created, false);
select pg_temp.expect('재등록의 새 알림 없음', (pg_temp.g('again')).notification_ids, '{}'::uuid[]);
select pg_temp.expect('자료 행은 하나', (select count(*) from public.premium_materials where storage_path = 'm/guide'), 1::bigint);
select pg_temp.expect('알림 행은 받는 사람마다 하나', (select count(*) from public.premium_notifications where notification_id = 'N-04'), 2::bigint);
select pg_temp.expect('로그는 하나', pg_temp.logs('s1', 'premium_material_upload'), 1::bigint);
select pg_temp.expect_error('다른 학생의 같은 저장 경로', pg_temp.add_sql('con', 's2', 'm/guide'), 'WC190');
do $$
begin
  execute pg_temp.add_sql('con', 's2', 'm/guide');
exception when sqlstate 'WC190' then
  perform pg_temp.expect('거절 메시지에 앞 학생의 자료 id 가 없다', sqlerrm, 'premium_material_path_taken');
end $$;

select pg_temp.add('s2', 'con', 's2', 'm/s2');
select pg_temp.expect('동의 없는 계약 학부모에게 알림 없음', pg_temp.notified((pg_temp.g('s2')).material_id), 's2');
select pg_temp.expect('정기 알림 문구', (select concat_ws('|', notification_id, content) from public.premium_notifications
  where id = any((pg_temp.g('s2')).notification_ids)), 'N-06|s2학생 학생의 수학 자료가 등록되었습니다.');

update public.parent_child_links set status = 'pending' where parent_id = pg_temp.id('mom');
select pg_temp.add('unlinked', 'con', 's1', 'm/unlinked', '옵션');
select pg_temp.expect('연결이 끊긴 계약 학부모에게 알림 없음', pg_temp.notified((pg_temp.g('unlinked')).material_id), 's1');
-- 학생마다 승인 연결은 하나라, 계약 학부모의 연결이 끊긴 자리에 다른 학부모를 잇는다.
select pg_temp.mk_parent('other', 's1');
select pg_temp.add('other', 'con', 's1', 'm/other', '옵션');
select pg_temp.expect('계약 학부모가 아닌 연결 학부모에게 알림 없음', pg_temp.notified((pg_temp.g('other')).material_id), 's1');
delete from public.parent_child_links where parent_id = pg_temp.id('other');
update public.parent_child_links set status = 'approved' where parent_id = pg_temp.id('mom');

-- 본사 관리자는 세 종류 모두 올린다. 메뉴 권한은 라우트가 본다.
select pg_temp.add('hq1', 'admin', 's1', 'm/hq1', '안내문');
select pg_temp.add('hq2', 'admin', 's1', 'm/hq2', '정기');
select pg_temp.add('hq3', 'noperm', 's1', 'm/hq3', '옵션');
select pg_temp.expect('본사 관리자 세 종류', (select string_agg(kind, ',' order by kind) from public.premium_materials
  where storage_path like 'm/hq%'), '안내문,옵션,정기');
select pg_temp.expect('본사 감사 로그', (select concat_ws(',', actor_kind, actor_email, teacher_id is null, actor_login_id is null)
  from public.admin_access_logs where meta->>'material_id' = (pg_temp.g('hq1')).material_id::text), 'hq,pw-admin@test.local,t,t');

-- 해제한 학생은 마지막 지정의 계약 학부모를 본다. 컨설턴트 담당은 끝나 본사가 올린다.
select pg_temp.release('s2');
select pg_temp.add('released', 'admin', 's2', 'm/released');
select pg_temp.expect('해제한 학생에게도 등록', (pg_temp.g('released')).created, true);
select pg_temp.expect('마지막 지정의 동의 없는 학부모', pg_temp.notified((pg_temp.g('released')).material_id), 's2');

select pg_temp.expect_error('담당이 아닌 학생', pg_temp.add_sql('con', 'far', 'm/x'), '42501');
select pg_temp.expect_error('학교 관리자', pg_temp.add_sql('head', 'hs', 'm/x'), '42501');
select pg_temp.expect_error('정지된 본사 관리자', pg_temp.add_sql('gone', 's1', 'm/x'), '42501');
select pg_temp.expect_error('학부모', pg_temp.add_sql('mom', 's1', 'm/x'), '42501');
update public.teachers set status = 'inactive' where id = pg_temp.id('con.id');
select pg_temp.expect_error('정지된 컨설턴트', pg_temp.add_sql('con', 's1', 'm/x'), '42501');
update public.teachers set status = 'active' where id = pg_temp.id('con.id');
select pg_temp.expect_error('지정된 적이 없는 학생', pg_temp.add_sql('admin', 'never', 'm/x'), 'WC190');
select pg_temp.expect_error('빈 항목', pg_temp.add_sql('con', 's1', 'm/x', '정기', '  '), 'WC190');
select pg_temp.expect_error('없는 종류', pg_temp.add_sql('con', 's1', 'm/x', '기타'), 'WC190');
update public.profiles set is_active = false where id = pg_temp.id('s1');
select pg_temp.expect_error('비활성 학생', pg_temp.add_sql('admin', 's1', 'm/x'), 'WC190');
select pg_temp.expect_error('권한 없는 사람은 비활성 학생에도 42501', pg_temp.add_sql('gone', 's1', 'm/x'), '42501');
update public.profiles set is_active = true where id = pg_temp.id('s1');

-- 회차.
select pg_temp.expect('정기 자료의 회차', (select round_id from public.premium_materials where storage_path = 'm/s2'), pg_temp.id('r.s2'));
select pg_temp.expect('안내문은 회차가 없다', (select round_id is null from public.premium_materials where storage_path = 'm/guide'), true);
select pg_temp.expect_error('다른 학생의 회차', pg_temp.add_sql('con', 's1', 'm/x', '정기', '수학', 'r.s2'), 'WC190');
select pg_temp.expect_error('해제된 회차', pg_temp.add_sql('con', 's1', 'm/x', '옵션', '수학', 'r.released'), 'WC190');
select pg_temp.expect_error('안내문에 준 회차', pg_temp.add_sql('con', 's1', 'm/x', '안내문', '수학', 'r.s1'), 'WC190');
select pg_temp.expect_error('정기에 빠진 회차', pg_temp.add_sql('con', 's1', 'm/x', '정기', '수학', 'none'), 'WC190');
select pg_temp.expect_error('옵션에 빠진 회차', pg_temp.add_sql('con', 's1', 'm/x', '옵션', '수학', 'none'), 'WC190');
select pg_temp.expect('거절은 아무것도 쓰지 않는다', (select count(*) from public.premium_materials where storage_path = 'm/x'), 0::bigint);

update public.premium_rounds set status = '해제' where id = pg_temp.id('r.s2');
select pg_temp.add('resend', 'admin', 's2', 'm/s2');
select pg_temp.expect('해제 뒤에 다시 보낸 완료 요청은 같은 자료', concat_ws(',', (pg_temp.g('resend')).material_id = (pg_temp.g('s2')).material_id,
  (pg_temp.g('resend')).created), 't,f');
select pg_temp.expect_error('해제된 회차의 새 경로', pg_temp.add_sql('admin', 's2', 'm/x'), 'WC190');

select pg_temp.expect_error('회차 상태는 등록과 해제만',
  format('update public.premium_rounds set status = %L where id = %L', '대기', pg_temp.id('r.s1')), '23514');
select pg_temp.expect_error('안내문 행에 회차를 둘 수 없다',
  format('update public.premium_materials set round_id = %L where storage_path = %L', pg_temp.id('r.s1'), 'm/guide'), '23514');
select pg_temp.expect_error('정기 행은 회차가 있어야 한다',
  'update public.premium_materials set round_id = null where storage_path = ''m/s2''', '23514');
select pg_temp.expect_error('자료가 있는 회차는 지울 수 없다',
  format('delete from public.premium_rounds where id = %L', pg_temp.id('r.s2')), '23503');
select pg_temp.expect('회차 외래키 색인', (select count(*) > 0 from pg_index i join pg_attribute a
  on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
  where i.indrelid = 'public.premium_materials'::regclass and a.attname = 'round_id'), true);
-- ---------- 학생 계정 진입 ----------
select pg_temp.mk_student('e1');
select pg_temp.mk_student('e2');
select pg_temp.mk_student('e3');
select pg_temp.designate('e1');
select pg_temp.designate('e2');
select pg_temp.designate('e3');

create function pg_temp.start_sql(p_actor text, p_student text, p_service text default '수행평가') returns text
language sql as $$
  select format('select public.fn_premium_entry_start(%L, %L, %L, %L)', pg_temp.id(p_actor), '203.0.113.7', pg_temp.id(p_student), p_service)
$$;
create function pg_temp.start(p_k text, p_student text, p_service text default '수행평가', p_actor text default 'con') returns void
language plpgsql as $$
declare
  v uuid;
begin
  execute pg_temp.start_sql(p_actor, p_student, p_service) into v;
  insert into fx values (p_k, v) on conflict (k) do update set v = excluded.v;
end $$;
create function pg_temp.finish() returns uuid language sql as $$
  select public.fn_premium_entry_end(pg_temp.id('con'), '203.0.113.7')
$$;
create function pg_temp.sess(p_k text) returns public.premium_entry_sessions language sql as $$
  select * from public.premium_entry_sessions where id = pg_temp.id(p_k)
$$;
-- 통과하면 '학생:서비스', 아니면 'none'.
create function pg_temp.entry(p_k text, p_actor text default 'con') returns text language sql as $$
  select coalesce((select f.k || ':' || e.service from public.fn_premium_entry_student(pg_temp.id(p_k), pg_temp.id(p_actor)) e
                     join fx f on f.v = e.student_id), 'none')
$$;

select pg_temp.start('a', 'e1');
select pg_temp.expect('진입 세션', (select concat_ws(',', consultant_id = pg_temp.id('con'), student_id = pg_temp.id('e1'),
  tenant_id = pg_temp.id('P'), service, expires_at = started_at + interval '8 hours', ended_at is null)
  from pg_temp.sess('a')), 't,t,t,수행평가,t,t');
select pg_temp.expect('진입 확인', pg_temp.entry('a'), 'e1:수행평가');
select pg_temp.expect('시작 로그', (select concat_ws(',', actor_kind, actor_login_id, teacher_id = pg_temp.id('con.id'),
  tenant_id = pg_temp.id('P'), meta->>'service', meta->>'session_id' = pg_temp.id('a')::text, meta->>'ip',
  meta->'before' = 'null'::jsonb, meta->'after'->>'expires_at' is not null)
  from public.admin_access_logs where target_id = pg_temp.id('e1') and action = 'student_entry_start'),
  'teacher,PWPPPPPPAAAAAA,t,t,수행평가,t,203.0.113.7,t,t');
select pg_temp.expect('요청마다 보는 함수는 쓸 수 없다', (select provolatile::text from pg_proc
  where proname = 'fn_premium_entry_student'), 's');

select pg_temp.start('b', 'e2', '심화탐구');
select pg_temp.expect('새 시작이 앞 세션을 닫는다', (select end_reason || ',' || (ended_at is not null) from pg_temp.sess('a')), 'replaced,true');
select pg_temp.expect('닫힌 세션은 진입 불가', pg_temp.entry('a'), 'none');
select pg_temp.expect('앞 학생의 종료 로그', (select concat_ws(',', meta->>'service', meta->>'session_id' = pg_temp.id('a')::text,
  meta->'after'->>'end_reason') from public.admin_access_logs
  where target_id = pg_temp.id('e1') and action = 'student_entry_end'), '수행평가,t,replaced');
select pg_temp.expect('열린 세션은 하나', (select count(*) from public.premium_entry_sessions
  where consultant_id = pg_temp.id('con') and ended_at is null), 1::bigint);
select pg_temp.expect('남의 세션 id', pg_temp.entry('b', 'con2'), 'none');
select pg_temp.expect('끝내면 그 세션 id', pg_temp.finish(), pg_temp.id('b'));
select pg_temp.expect('직접 종료', (select end_reason from pg_temp.sess('b')), 'manual');
select pg_temp.expect('종료한 세션은 진입 불가', pg_temp.entry('b'), 'none');
select pg_temp.expect('종료 로그', pg_temp.logs('e2', 'student_entry_end'), 1::bigint);
select pg_temp.expect('닫을 세션이 없으면 null', pg_temp.finish(), null::uuid);
select pg_temp.expect('닫을 세션이 없으면 로그 없음', pg_temp.logs('e2', 'student_entry_end'), 1::bigint);

create function pg_temp.expire(p_k text) returns void language sql as $$
  update public.premium_entry_sessions set started_at = now() - interval '9 hours', expires_at = now() - interval '1 hour'
   where id = pg_temp.id(p_k)
$$;
select pg_temp.start('c', 'e1', '자기평가');
select pg_temp.expire('c');
select pg_temp.expect('만료 뒤 진입 불가', pg_temp.entry('c'), 'none');
select pg_temp.start('d', 'e1');
select pg_temp.expect('만료한 앞 세션은 expired', (select end_reason || ',' || (ended_at = expires_at) from pg_temp.sess('c')), 'expired,true');
select pg_temp.expire('d');
select pg_temp.finish();
select pg_temp.expect('만료 뒤에 끝내면 expired', (select end_reason from pg_temp.sess('d')), 'expired');

select pg_temp.expect_error('받지 않는 서비스', pg_temp.start_sql('con', 'e1', '실시간코칭'), 'WC190');
select pg_temp.expect_error('담당이 아닌 학생은 시작 불가', pg_temp.start_sql('con', 'far'), '42501');
select pg_temp.expect_error('학교 관리자는 시작 불가', pg_temp.start_sql('head', 'hs'), '42501');
select pg_temp.expect_error('본사 관리자는 시작 불가', pg_temp.start_sql('admin', 'e1'), '42501');
select pg_temp.expect('대행 중이다', (select kind from public.fn_console_actor(pg_temp.id('proxy'))), 'hq_proxy');
select pg_temp.expect_error('콘솔 대행 중인 본사 관리자는 시작 불가', pg_temp.start_sql('proxy', 'e1'), '42501');

-- 요청마다 보는 조건. 하나를 깨고 진입과 시작을 본 뒤 되돌린다.
select pg_temp.start('e', 'e1');
create function pg_temp.blocked(t text, p_break text, p_restore text) returns void language plpgsql as $$
begin
  execute p_break;
  perform pg_temp.expect(t || ': 진입 불가', pg_temp.entry('e'), 'none');
  perform pg_temp.expect_error(t || ': 시작 불가', pg_temp.start_sql('con', 'e1'), '42501');
  execute p_restore;
  perform pg_temp.expect(t || ': 되돌리면 진입', pg_temp.entry('e'), 'e1:수행평가');
end $$;
select pg_temp.blocked('반을 옮긴 직후',
  format('update public.student_enrollments set class_id = %L where student_id = %L', pg_temp.id('C2'), pg_temp.id('e1')),
  format('update public.student_enrollments set class_id = %L where student_id = %L', pg_temp.id('C1'), pg_temp.id('e1')));
select pg_temp.blocked('컨설턴트 정지 직후',
  format('update public.teachers set status = ''inactive'' where id = %L', pg_temp.id('con.id')),
  format('update public.teachers set status = ''active'' where id = %L', pg_temp.id('con.id')));
select pg_temp.blocked('컨설턴트 계정 비활성',
  format('update public.profiles set is_active = false where id = %L', pg_temp.id('con')),
  format('update public.profiles set is_active = true where id = %L', pg_temp.id('con')));
select pg_temp.blocked('비밀번호 변경 필요',
  format('update public.teachers set must_change_password = true, temp_password_hash = ''x'' where id = %L', pg_temp.id('con.id')),
  format('update public.teachers set must_change_password = false, temp_password_hash = null where id = %L', pg_temp.id('con.id')));
select pg_temp.blocked('학생 비활성',
  format('update public.profiles set is_active = false where id = %L', pg_temp.id('e1')),
  format('update public.profiles set is_active = true where id = %L', pg_temp.id('e1')));
create function pg_temp.period(p_start integer, p_end integer) returns text language sql as $$
  select format('update public.premium_designations set start_date = %L, end_date = %L where id = %L',
    pg_temp.today() + p_start, pg_temp.today() + p_end, (pg_temp.d('e1')).id)
$$;
select pg_temp.blocked('이용 기간 전', pg_temp.period(1, 30), pg_temp.period(-1, 30));
select pg_temp.blocked('이용 기간 후', pg_temp.period(-30, -1), pg_temp.period(-1, 30));
select pg_temp.blocked('지정 기관이 학생의 기관과 다름',
  format('update public.premium_designations set tenant_id = %L where id = %L', pg_temp.id('Q'), (pg_temp.d('e1')).id),
  format('update public.premium_designations set tenant_id = %L where id = %L', pg_temp.id('P'), (pg_temp.d('e1')).id));

select pg_temp.release('e1');
select pg_temp.expect('해제 직후 진입 불가', pg_temp.entry('e'), 'none');
select pg_temp.start('f', 'e3');
select public.fn_delete_account(pg_temp.id('e3'));
select pg_temp.expect('학생 탈퇴 직후 진입 불가', pg_temp.entry('f'), 'none');

-- ---------- 상담 요청 ----------
select pg_temp.mk_student('q1');
select pg_temp.mk_student('qnever');
select pg_temp.designate('q1');
insert into public.admin_member_permissions (profile_id, resource_key, level) values (pg_temp.id('noperm'), 'premiumDesignations', 'none');

create function pg_temp.consult_sql(p_student text, p_service text default '수행평가', p_message text default '상담 원해요') returns text
language sql as $$
  select format('select * from public.fn_premium_request_consult(%L, %L, %L)', pg_temp.id(p_student), p_service, p_message)
$$;
create table pg_temp.asked (k text primary key, request_id bigint, ids uuid[]);
create function pg_temp.consult(p_k text, p_student text, p_message text default '상담 원해요') returns void
language plpgsql as $$
begin
  execute 'insert into asked select $1, r.* from (' || pg_temp.consult_sql(p_student, '수행평가', p_message) || ') r' using p_k;
end $$;
-- N-07 을 받은 사람들의 이름표.
create function pg_temp.received(p_k text) returns text language sql as $$
  select coalesce(string_agg(f.k, ',' order by f.k), '')
    from public.premium_notifications n join fx f on f.v = n.recipient_id
   where n.notification_id = 'N-07' and n.event_key like '%:' || (select request_id from asked where k = p_k)
$$;
-- 함수가 돌려준 id 와 이번 요청의 알림 행이 같은가.
create function pg_temp.returned(p_k text) returns boolean language sql as $$
  select coalesce((select array_agg(x order by x) from unnest(a.ids) x), '{}')
       = coalesce((select array_agg(n.id order by n.id) from public.premium_notifications n
                    where n.notification_id = 'N-07' and n.event_key like '%:' || a.request_id), '{}')
    from asked a where a.k = p_k
$$;
create function pg_temp.request(p_k text) returns public.premium_consult_requests language sql as $$
  select r.* from public.premium_consult_requests r join asked a on a.request_id = r.id where a.k = p_k
$$;

select pg_temp.consult('one', 'q1');
select pg_temp.expect('요청 행', (select concat_ws(',', student_id = pg_temp.id('q1'), name,
  phone = (pg_temp.d('q1')).phone, email = '', service, message, status) from pg_temp.request('one')),
  't,q1학생,t,t,수행평가,상담 원해요,new');
select pg_temp.expect('담당 컨설턴트와 메뉴 권한 있는 본사 관리자', pg_temp.received('one'), 'admin,con');
select pg_temp.expect('새 알림 id', pg_temp.returned('one'), true);
select pg_temp.expect('알림 문구', (select string_agg(distinct content, '|') from public.premium_notifications
  where notification_id = 'N-07' and student_id = pg_temp.id('q1')), 'q1학생 학생이 상담을 요청했습니다.');

insert into public.admin_members (profile_id, status) values (pg_temp.id('con'), 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level) values (pg_temp.id('con'), 'premiumDesignations', 'view');
select pg_temp.consult('both', 'q1', '');
select pg_temp.expect('양쪽에 있는 사람은 한 행', pg_temp.received('both'), 'admin,con');
select pg_temp.expect('내용은 비어도 된다', (select message from pg_temp.request('both')), '');
delete from public.admin_members where profile_id = pg_temp.id('con');

select pg_temp.expect_error('서비스가 비면 거절', pg_temp.consult_sql('q1', ''), 'WC190');
select pg_temp.expect_error('지정된 적 없는 학생', pg_temp.consult_sql('qnever'), 'WC190');
update public.profiles set is_active = false where id = pg_temp.id('q1');
select pg_temp.expect_error('비활성 학생', pg_temp.consult_sql('q1'), 'WC190');
update public.profiles set is_active = true where id = pg_temp.id('q1');

update public.premium_designations set start_date = pg_temp.today() - 30, end_date = pg_temp.today() - 1 where id = (pg_temp.d('q1')).id;
select pg_temp.consult('ended', 'q1');
select pg_temp.expect('이용 기간이 끝나도 받는다', pg_temp.received('ended'), 'admin,con');

update public.premium_designations set phone = '' where id = (pg_temp.d('q1')).id;
select pg_temp.expect_error('연락처가 비면 거절', pg_temp.consult_sql('q1'), 'WC190');
update public.premium_designations set phone = '01012345678' where id = (pg_temp.d('q1')).id;

-- 받을 사람이 없어도 요청은 남는다.
select pg_temp.release('q1');
update public.admin_members set status = 'suspended' where profile_id = pg_temp.id('admin');
select pg_temp.consult('nobody', 'q1');
select pg_temp.expect('받을 사람이 없어도 요청 행', (select count(*) from pg_temp.request('nobody')), 1::bigint);
select pg_temp.expect('알림 없음', (select cardinality(ids) from asked where k = 'nobody'), 0);
update public.admin_members set status = 'active' where profile_id = pg_temp.id('admin');


-- ---------- 해제돼 예전 학교 반으로 돌아간 학생 ----------
insert into public.classes (tenant_id, school_year, grade, name) values (pg_temp.id('S'), 2026, '고1', 'SC1');
insert into fx select 'SC1', id from public.classes where tenant_id = pg_temp.id('S') and name = 'SC1';
select pg_temp.mk_teacher('sch', 'S', 'homeroom', 'PWSSSSSSAAAAAA', array['SC1']);
select pg_temp.mk_student('back');
update public.student_enrollments set class_id = pg_temp.id('SC1') where student_id = pg_temp.id('back');
select pg_temp.designate('back');
select pg_temp.release('back');
select pg_temp.expect('예전 학교 반으로 돌아온다', (select e.class_id from public.student_enrollments e
  join public.profiles p on p.id = e.student_id and p.tenant_id = e.tenant_id
  where e.student_id = pg_temp.id('back') and e.school_year = 2026 and e.status = 'active'), pg_temp.id('SC1'));
select pg_temp.expect('학교 반 담임은 담당이 아니다', public.fn_premium_is_assigned(pg_temp.id('sch'), pg_temp.id('back')), false);
select pg_temp.expect_error('학교 반 담임의 자료 올리기',
  pg_temp.add_sql('sch', 'back', 'pw/back-sch', '안내문', '안내'), '42501');
select pg_temp.expect_error('학교 반 담임의 진입 시작', pg_temp.start_sql('sch', 'back'), '42501');
select pg_temp.add('back-admin', 'admin', 'back', 'pw/back-admin', '안내문', '안내');
select pg_temp.expect('본사 관리자는 해제한 학생에게 올린다',
  (select count(*) from public.premium_materials where student_id = pg_temp.id('back')), 1::bigint);
select pg_temp.consult('back', 'back');
select pg_temp.expect('학교 반 담임은 상담 알림을 받지 않는다', pg_temp.received('back'), 'admin');

-- 학생 행을 지우면 회차와 자료가 함께 지워지고 회차 외래키가 막지 않는다.
delete from public.profiles where id = pg_temp.id('s2');
select pg_temp.expect('학생 삭제 뒤 자료와 회차', (select count(*) from public.premium_materials where student_id = pg_temp.id('s2'))
  + (select count(*) from public.premium_rounds where student_id = pg_temp.id('s2')), 0::bigint);

set local role anon;
select pg_temp.expect_error('anon 자료 등록', $q$select * from public.fn_premium_add_material(null, null, null, '정기', null, 'a', 'a', 'a', 1, 'a')$q$, '42501');
set local role authenticated;
select pg_temp.expect_error('authenticated 자료 등록', $q$select * from public.fn_premium_add_material(null, null, null, '정기', null, 'a', 'a', 'a', 1, 'a')$q$, '42501');
reset role;
set local role anon;
select pg_temp.expect_error('anon 진입 시작', $q$select public.fn_premium_entry_start(null, null, null, '수행평가')$q$, '42501');
set local role authenticated;
select pg_temp.expect_error('authenticated 진입 시작', $q$select public.fn_premium_entry_start(null, null, null, '수행평가')$q$, '42501');
reset role;
set local role anon;
select pg_temp.expect_error('anon 진입 종료', $q$select public.fn_premium_entry_end(null, null)$q$, '42501');
set local role authenticated;
select pg_temp.expect_error('authenticated 진입 종료', $q$select public.fn_premium_entry_end(null, null)$q$, '42501');
reset role;
set local role anon;
select pg_temp.expect_error('anon 진입 확인', $q$select * from public.fn_premium_entry_student(null, null)$q$, '42501');
set local role authenticated;
select pg_temp.expect_error('authenticated 진입 확인', $q$select * from public.fn_premium_entry_student(null, null)$q$, '42501');
reset role;

set local role anon;
select pg_temp.expect_error('anon 상담 요청', $q$select * from public.fn_premium_request_consult(null, null, null)$q$, '42501');
set local role authenticated;
select pg_temp.expect_error('authenticated 상담 요청', $q$select * from public.fn_premium_request_consult(null, null, null)$q$, '42501');
reset role;

rollback;
