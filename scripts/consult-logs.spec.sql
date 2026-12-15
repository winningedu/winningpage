-- =====================================================================
-- 회원 상담 기록 SQL 스펙: member_consult_logs 의 삭제 연쇄, CHECK, 권한
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/consult-logs.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지
-- 않는다. 단언 실패는 예외로 터져 psql 이 비정상 종료(ON_ERROR_STOP)한다.
-- =====================================================================
begin;

create function pg_temp.expect_text(t text, got text, want text) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

-- sql 을 실행해 나는 SQLSTATE. 오류가 없으면 'ok'.
create function pg_temp.state_of(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

create function pg_temp.mk_member(p_email text, p_member_type text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, '', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, email, member_type, time_zone)
  values (v_id, p_email, 'user', p_email, p_member_type, 'Asia/Seoul');
  return v_id;
end $$;

create function pg_temp.mk_log(p_member uuid, p_counselor uuid, p_by uuid) returns uuid
language sql as $$
  insert into public.member_consult_logs (member_id, kind, counselor_id, status, consulted_at, content, created_by)
  values (p_member, 'visit', p_counselor, 'done', now(), '상담 내용', p_by)
  returning id;
$$;

create temp table fx (k text primary key, v uuid);
insert into fx values ('student', pg_temp.mk_member('student@consult-spec.test', 'student'));
insert into fx values ('mentor', pg_temp.mk_member('mentor@consult-spec.test', 'mentor'));
insert into fx values ('admin', pg_temp.mk_member('admin@consult-spec.test', null));
insert into fx values ('kept', pg_temp.mk_member('kept@consult-spec.test', 'student'));
insert into fx values ('payer', pg_temp.mk_member('payer@consult-spec.test', 'parent'));

-- 1) 삭제 탈퇴(주문 등 보존 기록 없음): 회원 행이 지워지면 상담 기록도 지워진다
insert into fx values ('log_student', pg_temp.mk_log((select v from fx where k = 'student'), (select v from fx where k = 'mentor'), (select v from fx where k = 'admin')));
select pg_temp.expect_text('삭제 탈퇴 결과', public.fn_delete_account((select v from fx where k = 'student')), 'deleted');
select pg_temp.expect_text(
  '삭제 탈퇴 뒤 기록 수',
  (select count(*)::text from public.member_consult_logs where id = (select v from fx where k = 'log_student')),
  '0'
);

-- 2) 익명화 탈퇴(주문이 있어 profiles 가 남음): 기록은 회원에 붙은 채 남는다
insert into public.orders (id, user_id, amount, list_amount, customer_email, student_profile_id, parent_profile_id)
values ('consult-spec-order', (select v from fx where k = 'payer'), 1000, 1000, 'kept@consult-spec.test', (select v from fx where k = 'kept'), (select v from fx where k = 'payer'));
insert into fx values ('log_kept', pg_temp.mk_log((select v from fx where k = 'kept'), null, (select v from fx where k = 'admin')));
select pg_temp.expect_text('익명화 탈퇴 결과', public.fn_delete_account((select v from fx where k = 'kept')), 'anonymized');
select pg_temp.expect_text(
  '익명화 뒤 기록의 회원',
  (select member_id::text from public.member_consult_logs where id = (select v from fx where k = 'log_kept')),
  (select v::text from fx where k = 'kept')
);

-- 3) 상담자와 작성자 행이 지워지면 null 이 되고 기록은 남는다
insert into fx values ('log_other', pg_temp.mk_log((select v from fx where k = 'kept'), (select v from fx where k = 'mentor'), (select v from fx where k = 'admin')));
delete from public.profiles where id in ((select v from fx where k = 'mentor'), (select v from fx where k = 'admin'));
select pg_temp.expect_text(
  '상담자와 작성자 삭제 뒤',
  (select coalesce(counselor_id::text, 'null') || ',' || coalesce(created_by::text, 'null') from public.member_consult_logs where id = (select v from fx where k = 'log_other')),
  'null,null'
);

-- 4) CHECK 3개
select pg_temp.expect_text(
  '모르는 유형',
  pg_temp.state_of(format($q$insert into public.member_consult_logs (member_id, kind, status, consulted_at, content) values (%L, 'phone', 'done', now(), 'x')$q$, (select v from fx where k = 'kept'))),
  '23514'
);
select pg_temp.expect_text(
  '모르는 상태',
  pg_temp.state_of(format($q$insert into public.member_consult_logs (member_id, kind, status, consulted_at, content) values (%L, 'visit', 'canceled', now(), 'x')$q$, (select v from fx where k = 'kept'))),
  '23514'
);
select pg_temp.expect_text(
  '빈 내용',
  pg_temp.state_of(format($q$insert into public.member_consult_logs (member_id, kind, status, consulted_at, content) values (%L, 'visit', 'done', now(), '')$q$, (select v from fx where k = 'kept'))),
  '23514'
);
select pg_temp.expect_text(
  '3001자 내용',
  pg_temp.state_of(format($q$insert into public.member_consult_logs (member_id, kind, status, consulted_at, content) values (%L, 'visit', 'done', now(), repeat('가', 3001))$q$, (select v from fx where k = 'kept'))),
  '23514'
);
select pg_temp.expect_text(
  '3000자 내용',
  pg_temp.state_of(format($q$insert into public.member_consult_logs (member_id, kind, status, consulted_at, content) values (%L, 'visit', 'done', now(), repeat('가', 3000))$q$, (select v from fx where k = 'kept'))),
  'ok'
);

-- 5) 없는 회원은 FK 위반(23503)이고 제약 이름으로 갈린다
select pg_temp.expect_text(
  '없는 회원',
  pg_temp.state_of($q$insert into public.member_consult_logs (member_id, kind, status, consulted_at, content) values (gen_random_uuid(), 'visit', 'done', now(), 'x')$q$),
  '23503'
);

-- 6) anon 과 authenticated 는 읽지도 쓰지도 못한다(표 권한이 없다)
select pg_temp.expect_text(
  'anon, authenticated 권한',
  (
    select string_agg(r || ':' || p || '=' || has_table_privilege(r, 'public.member_consult_logs', p)::text, ',' order by r, p)
    from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p
  ),
  'anon:delete=false,anon:insert=false,anon:select=false,anon:update=false,authenticated:delete=false,authenticated:insert=false,authenticated:select=false,authenticated:update=false'
);
select pg_temp.expect_text(
  'service_role 권한',
  (
    select string_agg(p || '=' || has_table_privilege('service_role', 'public.member_consult_logs', p)::text, ',' order by p)
    from unnest(array['select', 'insert', 'delete']) p
  ),
  'delete=true,insert=true,select=true'
);

rollback;
