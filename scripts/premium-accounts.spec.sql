-- =====================================================================
-- 발급 계정의 표와 함수 (U1)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/premium-accounts.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터진다.
-- 이름과 번호는 지어낸 값이다.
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

-- 거절의 sqlstate, message, detail, hint 를 한 줄로 돌려준다. 이름과 번호가 섞였는지 볼 때 쓴다.
create function pg_temp.error_text(p_sql text) returns text
language plpgsql as $$
declare
  v_state text;
  v_message text;
  v_detail text;
  v_hint text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text,
    v_detail = pg_exception_detail, v_hint = pg_exception_hint;
  return concat_ws('|', v_state, v_message, v_detail, v_hint);
end $$;

grant execute on function pg_temp.expect_error(text, text, text) to anon, authenticated, service_role;

create temp table fx (k text primary key, v uuid);
grant select on fx to anon, authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

-- Supabase Admin API 가 만든 계정만 있는 상태(프로필 없음).
create function pg_temp.mk_auth(p_k text, p_email text) returns uuid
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
  insert into fx values (p_k, v_id);
  return v_id;
end $$;

create function pg_temp.mk_member(p_k text, p_type text, p_username text, p_name text, p_phone text default null) returns uuid
language plpgsql as $$
declare
  v_id uuid := pg_temp.mk_auth(p_k, 'ia-' || p_k || '@test.local');
begin
  insert into public.profiles (id, name, role, username, phone, member_type, time_zone)
  values (v_id, p_name, 'user', p_username, p_phone, p_type, 'Asia/Kathmandu')
  on conflict (id) do update set name = excluded.name, username = excluded.username,
    phone = excluded.phone, member_type = excluded.member_type;
  return v_id;
end $$;

-- fn_issue_account 를 부르는 문장. 행위자는 'admin' 이다.
create function pg_temp.issue_sql(p_k text, p_login text, p_type text, p_name text, p_phone text,
                                  p_guardian text default null, p_expires interval default '14 days') returns text
language sql as $$
  select format(
    'select public.fn_issue_account(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
    pg_temp.id('admin'), '203.0.113.7', pg_temp.id(p_k), p_login, p_type, p_name, p_phone, p_guardian,
    '시험학교', date '2009-05-05', 'Asia/Kathmandu', 'hash-' || p_k, now() + p_expires)
$$;
create function pg_temp.issue(p_k text, p_login text, p_type text, p_name text, p_phone text,
                              p_guardian text default null, p_expires interval default '14 days') returns void
language plpgsql as $$
begin
  execute pg_temp.issue_sql(p_k, p_login, p_type, p_name, p_phone, p_guardian, p_expires);
end $$;

create function pg_temp.hash_of(p_k text) returns text
language sql as $$ select temp_password_hash from public.issued_accounts where profile_id = pg_temp.id(p_k) $$;
create function pg_temp.expiry_of(p_k text) returns timestamptz
language sql as $$ select temp_expires_at from public.issued_accounts where profile_id = pg_temp.id(p_k) $$;
create function pg_temp.logs(p_action text, p_k text default null) returns bigint
language sql as $$
  select count(*) from public.admin_access_logs l
   where l.resource_key = 'issuedAccounts' and l.action = p_action
     and (p_k is null or l.target_id = pg_temp.id(p_k))
$$;
-- 프로필과 발급 행 가운데 남은 수. 거절된 발급은 둘 다 남기지 않는다.
create function pg_temp.written(p_k text) returns bigint
language sql as $$
  select (select count(*) from public.profiles where id = pg_temp.id(p_k) and member_type is not null)
       + (select count(*) from public.issued_accounts where profile_id = pg_temp.id(p_k))
$$;

select pg_temp.mk_member('admin', null, null, '시험관리자');
update public.profiles set role = 'admin', email = 'ia-admin@test.local' where id = pg_temp.id('admin');

-- ---------------------------------------------------------------------
-- 발급
-- ---------------------------------------------------------------------
select pg_temp.mk_auth('kid', 'wp27abcd@issued.test.local');

grant execute on function pg_temp.id(text) to authenticated, service_role;
do $$
declare
  v_sql text := pg_temp.issue_sql('kid', 'wp27ABCD', 'student', '시험학생', '010-0000-1001', '010-0000-2001');
begin
  set local role service_role;
  execute v_sql;
  reset role;
end $$;

select pg_temp.expect('발급: 프로필에 명단 값이 들어간다',
  (select concat_ws('|', name, role, username, phone, guardian_phone, member_type, school_name, birth_date, time_zone)
     from public.profiles where id = pg_temp.id('kid')),
  '시험학생|user|wp27ABCD|010-0000-1001|010-0000-2001|student|시험학교|2009-05-05|Asia/Kathmandu');
select pg_temp.expect('발급: profiles.email 은 빈다',
  (select email from public.profiles where id = pg_temp.id('kid')), null::text);
select pg_temp.expect('발급: 해시가 들어간다', pg_temp.hash_of('kid'), 'hash-kid');
select pg_temp.expect('발급: account_issue 한 줄', pg_temp.logs('account_issue', 'kid'), 1::bigint);

-- 학생 본인 번호가 없으면 phone 을 비운다.
select pg_temp.mk_auth('nophone', 'wp27efgh@issued.test.local');
select pg_temp.issue('nophone', 'wp27EFGH', 'student', '시험둘째', '', '010-0000-2001');
select pg_temp.expect('발급: 빈 번호는 null',
  (select phone from public.profiles where id = pg_temp.id('nophone')), null::text);

-- dev 의 handle_new_user 가 먼저 만든 빈 프로필은 채운다.
select pg_temp.mk_auth('pre', 'wp27jklm@issued.test.local');
insert into public.profiles (id, role, email, time_zone)
values (pg_temp.id('pre'), 'user', 'wp27jklm@issued.test.local', 'Asia/Kathmandu')
on conflict (id) do nothing;
select pg_temp.issue('pre', 'wp27JKLM', 'student', '시험셋째', '010-0000-1003');
select pg_temp.expect('발급: 빈 프로필을 채우고 email 을 비운다',
  (select concat_ws('|', name, member_type, coalesce(email, 'null')) from public.profiles where id = pg_temp.id('pre')),
  '시험셋째|student|null');

-- 회원 유형이 있는 프로필은 덮어쓰지 않는다.
select pg_temp.mk_member('ordinary', 'student', 'ordinary-id', '시험일반', '010-0000-3001');
select pg_temp.expect_error('발급: 기존 회원 id 는 거절',
  pg_temp.issue_sql('ordinary', 'wp27NPQR', 'student', '시험새이름', '010-0000-3999'), '23505');
select pg_temp.expect('발급: 기존 회원은 그대로',
  (select name || '|' || username from public.profiles where id = pg_temp.id('ordinary')), '시험일반|ordinary-id');

-- 겹치는 아이디와 휴대폰은 둘 다 남기지 않는다.
select pg_temp.mk_auth('dup', 'dup@issued.test.local');
select pg_temp.expect_error('발급: 겹치는 아이디(대소문자 무시)',
  pg_temp.issue_sql('dup', 'WP27abcd', 'student', '시험넷째', '010-0000-1004'), '23505');
select pg_temp.expect_error('발급: 겹치는 휴대폰',
  pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험넷째', '01000001001'), '23505');
select pg_temp.expect('발급: 겹침 거절 뒤 남은 행 없음', pg_temp.written('dup'), 0::bigint);
select pg_temp.expect('발급: 겹침 오류에 이름과 번호 없음',
  pg_temp.error_text(pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험넷째', '01000001001')) ~ '시험|0000', false);

-- 이름이 같고 번호(phone 이나 guardian_phone)가 같으면 거절한다.
select pg_temp.expect_error('발급: 같은 이름, 같은 phone(숫자만 견줌)',
  pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험일반', '010 0000 3001'), 'WC199');
select pg_temp.expect_error('발급: 같은 이름, 같은 guardian_phone',
  pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험학생', '', '01000002001'), 'WC199');
select pg_temp.expect_error('발급: 같은 이름, 새 phone 이 기존 guardian_phone',
  pg_temp.issue_sql('dup', 'wp27STUV', 'student', ' 시험학생 ', '010-0000-2001'), 'WC199');
select pg_temp.expect_error('발급: 같은 이름, 새 guardian_phone 이 기존 phone',
  pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험일반', '', '010-0000-3001'), 'WC199');
select pg_temp.expect('발급: 중복 회원 거절 뒤 남은 행 없음', pg_temp.written('dup'), 0::bigint);
select pg_temp.expect('발급: 중복 회원 오류에 이름과 번호 없음',
  pg_temp.error_text(pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험일반', '010-0000-3001')) ~ '시험|0000', false);

-- 학부모 번호를 guardian_phone 으로 둔 자녀(이름이 다름)는 받는다.
select pg_temp.mk_auth('mom', 'wp27wxyz@issued.test.local');
select pg_temp.issue('mom', 'wp27WXYZ', 'parent', '시험학부모', '010-0000-4001');
select pg_temp.mk_auth('child2', 'wp27bcde@issued.test.local');
select pg_temp.issue('child2', 'wp27BCDE', 'student', '시험자녀', '', '010-0000-4001');
select pg_temp.expect('발급: 학부모 번호를 둔 자녀', pg_temp.written('child2'), 2::bigint);

select pg_temp.expect_error('발급: teacher 거절',
  pg_temp.issue_sql('dup', 'wp27STUV', 'teacher', '시험다섯', '010-0000-1005'), '22023');
select pg_temp.expect_error('발급: mentor 거절',
  pg_temp.issue_sql('dup', 'wp27STUV', 'mentor', '시험다섯', '010-0000-1005'), '22023');
select pg_temp.expect_error('발급: 유형 없음 거절',
  pg_temp.issue_sql('dup', 'wp27STUV', null, '시험다섯', '010-0000-1005'), '22023');
select pg_temp.expect_error('발급: 잘못된 시간대',
  replace(pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험다섯', '010-0000-1005'), 'Asia/Kathmandu', 'No/Where'), '23514');
select pg_temp.expect('발급: 제약 오류에 이름과 번호 없음',
  pg_temp.error_text(replace(pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험다섯', '010-0000-1005'),
    'Asia/Kathmandu', 'No/Where')) ~ '시험|0000', false);

-- ---------------------------------------------------------------------
-- 아이디를 이메일로 바꾸기
-- ---------------------------------------------------------------------
select pg_temp.expect('로그인: 발급 아이디', public.fn_login_resolve_email('wp27ABCD'), 'wp27abcd@issued.test.local');
select pg_temp.expect('로그인: 대소문자와 공백 무시', public.fn_login_resolve_email('  WP27abcd '), 'wp27abcd@issued.test.local');
update auth.users set email = 'ia-changed@test.local' where id = pg_temp.id('kid');
select pg_temp.expect('로그인: 바뀐 이메일', public.fn_login_resolve_email('wp27abcd'), 'ia-changed@test.local');
select pg_temp.mk_member('teacher', 'teacher', 'PA-Teacher1', '시험선생');
select pg_temp.expect('로그인: 선생님은 그대로',
  public.fn_login_resolve_email(' pa-teacher1 '), 'pa-teacher1@teacher.schoolmentor.kr');
select pg_temp.expect('로그인: 일반 학생은 값 없음', public.fn_login_resolve_email('ordinary-id'), null::text);

-- ---------------------------------------------------------------------
-- 권한: anon 과 authenticated 는 표와 함수를 쓰지 못한다
-- ---------------------------------------------------------------------
create function pg_temp.expect_denied(p_role text) returns void
language plpgsql as $$
declare
  v_sql text;
  v_statements text[] := array[
    'select 1 from public.issued_accounts',
    format('insert into public.issued_accounts (profile_id, temp_expires_at) values (%L, now())', pg_temp.id('ordinary')),
    'update public.issued_accounts set temp_password_hash = null',
    'delete from public.issued_accounts',
    pg_temp.issue_sql('dup', 'wp27STUV', 'student', '시험다섯', '010-0000-1005'),
    format('select public.fn_first_password_claim(%L, %L)', pg_temp.id('kid'), 'hash-kid'),
    format('select public.fn_first_password_restore(%L, %L, now())', pg_temp.id('kid'), 'hash-kid'),
    format('select public.fn_issued_account_reissue(%L, %L, %L, %L, now())', pg_temp.id('admin'), '203.0.113.7', 'wp27ABCD', 'h'),
    'select public.fn_login_resolve_email(''wp27ABCD'')'
  ];
begin
  foreach v_sql in array v_statements loop
    execute format('set local role %I', p_role);
    perform pg_temp.expect_error(p_role || ': ' || left(v_sql, 60), v_sql, '42501');
    reset role;
  end loop;
end $$;
select pg_temp.expect_denied('anon');
select pg_temp.expect_denied('authenticated');

select pg_temp.expect('service_role 은 표를 읽고 쓴다',
  has_table_privilege('service_role', 'public.issued_accounts', 'select, insert, update, delete'), true);
select pg_temp.expect('service_role 은 함수를 실행한다: ' || f, has_function_privilege('service_role', f::regprocedure, 'execute'), true)
  from unnest(array[
    'public.fn_issue_account(uuid,text,uuid,text,text,text,text,text,text,date,text,text,timestamptz)',
    'public.fn_first_password_claim(uuid,text)',
    'public.fn_first_password_restore(uuid,text,timestamptz)',
    'public.fn_issued_account_reissue(uuid,text,text,text,timestamptz)',
    'public.fn_login_resolve_email(text)'
  ]) f;
select pg_temp.expect('RLS 가 켜져 있고 정책이 없다',
  (select c.relrowsecurity and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
     from pg_class c where c.oid = 'public.issued_accounts'::regclass), true);

-- ---------------------------------------------------------------------
-- 첫 비밀번호: 자리 잡기와 되돌리기
-- ---------------------------------------------------------------------
select pg_temp.expect('claim: 틀린 해시', public.fn_first_password_claim(pg_temp.id('kid'), 'wrong'), false);
select pg_temp.expect('claim: null 해시', public.fn_first_password_claim(pg_temp.id('kid'), null), false);
select pg_temp.mk_auth('late', 'wp27fghj@issued.test.local');
select pg_temp.issue('late', 'wp27FGHJ', 'student', '시험만료', '010-0000-1006', null, '-1 second');
select pg_temp.expect('claim: 기한 지남', public.fn_first_password_claim(pg_temp.id('late'), 'hash-late'), false);
select pg_temp.expect('claim: 거절은 기록하지 않는다', pg_temp.logs('password_set'), 0::bigint);
select pg_temp.expect('claim: 거절은 해시를 둔다', pg_temp.hash_of('kid') || pg_temp.hash_of('late'), 'hash-kidhash-late');

select pg_temp.expect('claim: 처음은 true', public.fn_first_password_claim(pg_temp.id('kid'), 'hash-kid'), true);
select pg_temp.expect('claim: 두 번째는 false', public.fn_first_password_claim(pg_temp.id('kid'), 'hash-kid'), false);
select pg_temp.expect('claim: 해시를 비운다', pg_temp.hash_of('kid'), null::text);
select pg_temp.expect('claim: password_set 한 줄', pg_temp.logs('password_set', 'kid'), 1::bigint);

select pg_temp.expect('claim: 본인이 한 일 표시',
  (select meta from public.admin_access_logs where resource_key = 'issuedAccounts' and action = 'password_set'), '{"self": true}'::jsonb);

select pg_temp.expect('restore: 기한이 다르면 false',
  public.fn_first_password_restore(pg_temp.id('kid'), 'hash-kid', pg_temp.expiry_of('kid') + interval '1 microsecond'), false);
select pg_temp.expect('restore: 기한이 null 이면 false', public.fn_first_password_restore(pg_temp.id('kid'), 'hash-kid', null), false);
select pg_temp.expect('restore: 기한 거절은 해시를 비운 채 둔다', pg_temp.hash_of('kid'), null::text);
select pg_temp.expect('restore: 빈 해시는 되돌린다',
  public.fn_first_password_restore(pg_temp.id('kid'), 'hash-kid', pg_temp.expiry_of('kid')), true);
select pg_temp.expect('restore: 해시가 돌아온다', pg_temp.hash_of('kid'), 'hash-kid');
select pg_temp.expect('restore: 되돌림 표시 한 줄',
  (select count(*) from public.admin_access_logs
    where resource_key = 'issuedAccounts' and action = 'password_set' and target_id = pg_temp.id('kid')
      and meta = '{"undone": true, "self": true}'::jsonb), 1::bigint);
select pg_temp.expect('restore: 해시가 있으면 false', public.fn_first_password_restore(pg_temp.id('kid'), 'other', pg_temp.expiry_of('kid')), false);
select pg_temp.expect('restore: 덮어쓰지 않는다', pg_temp.hash_of('kid'), 'hash-kid');
select pg_temp.expect('restore: 거절은 기록하지 않는다', pg_temp.logs('password_set', 'kid'), 2::bigint);

-- ---------------------------------------------------------------------
-- 다시 발급
-- ---------------------------------------------------------------------
insert into public.kakao_links (user_id, kakao_id) values
  (pg_temp.id('kid'), 9000000001), (pg_temp.id('ordinary'), 9000000002);
select public.fn_first_password_claim(pg_temp.id('kid'), 'hash-kid');

select pg_temp.expect('reissue: 프로필 id 를 돌려준다',
  public.fn_issued_account_reissue(pg_temp.id('admin'), '203.0.113.7', ' WP27abcd ', 'hash-new', now() + interval '14 days'),
  pg_temp.id('kid'));
select pg_temp.expect('reissue: 새 해시', pg_temp.hash_of('kid'), 'hash-new');
select pg_temp.expect('reissue: 새 기한',
  (select temp_expires_at from public.issued_accounts where profile_id = pg_temp.id('kid')), now() + interval '14 days');
select pg_temp.expect('reissue: 그 회원의 카카오 연결만 지운다',
  (select string_agg(kakao_id::text, ',') from public.kakao_links where kakao_id in (9000000001, 9000000002)), '9000000002');
select pg_temp.expect('reissue: account_reissue 한 줄', pg_temp.logs('account_reissue', 'kid'), 1::bigint);
select pg_temp.expect('reissue 뒤 옛 해시의 restore 는 false', public.fn_first_password_restore(pg_temp.id('kid'), 'hash-kid', pg_temp.expiry_of('kid')), false);
select pg_temp.expect('reissue 뒤 옛 해시의 claim 은 false', public.fn_first_password_claim(pg_temp.id('kid'), 'hash-kid'), false);
select pg_temp.expect('reissue 한 해시는 남는다', pg_temp.hash_of('kid'), 'hash-new');

select pg_temp.expect_error('reissue: ' || x,
  format('select public.fn_issued_account_reissue(%L, %L, %L, %L, now())', pg_temp.id('admin'), '203.0.113.7', x, 'h'), 'P0002')
  from unnest(array['pa-teacher1', 'ordinary-id', 'wp27ZZZZ']) x;
select pg_temp.expect('reissue 거절: 카카오 그대로',
  (select count(*) from public.kakao_links where user_id = pg_temp.id('ordinary')), 1::bigint);
select pg_temp.expect('reissue 거절: 기록 없음', pg_temp.logs('account_reissue'), 1::bigint);

-- ---------------------------------------------------------------------
-- 기록: 제약을 지키고 해시, 이름, 번호가 없다
-- ---------------------------------------------------------------------
select pg_temp.expect('기록: 행위자 종류와 식별자',
  (select bool_and(actor_kind = 'hq' and coalesce(actor_email, actor_login_id) is not null)
     from public.admin_access_logs where resource_key = 'issuedAccounts'), true);
select pg_temp.expect('기록: 해시, 이름, 번호 없음',
  (select count(*) from public.admin_access_logs l
    where l.resource_key = 'issuedAccounts' and l::text ~ 'hash-|시험|010[- ]?0000'), 0::bigint);

-- ---------------------------------------------------------------------
-- 발급 회원은 아이디를 스스로 바꾸지 못한다. 바꾸면 다시 발급이 그 계정을 찾지 못한다.
-- ---------------------------------------------------------------------
create function pg_temp.sign_in(p_k text, p_role text default 'authenticated') returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_k), 'role', p_role)::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(pg_temp.id(p_k)::text, ''), true);
  perform set_config('request.jwt.claim.role', p_role, true);
end $$;
create function pg_temp.set_own(p_k text, p_set text) returns text
language sql as $$ select format('update public.profiles set %s where id = %L', p_set, pg_temp.id(p_k)) $$;
create function pg_temp.username_of(p_k text) returns text
language sql as $$ select username from public.profiles where id = pg_temp.id(p_k) $$;
grant execute on function pg_temp.set_own(text, text) to authenticated, service_role;

select pg_temp.sign_in('child2');
set local role authenticated;
select pg_temp.expect_error('아이디 잠금: 발급 회원 ' || x, pg_temp.set_own('child2', x), 'P0001')
  from unnest(array['username = ''renamed-id''', 'username = ''''', 'username = null', 'username = ''wp27bcde''']) x;
-- 같은 값을 다시 쓰는 저장과 다른 칸은 그대로 된다.
update public.profiles set username = 'wp27BCDE', school_name = '바꾼학교' where id = pg_temp.id('child2');
select pg_temp.expect_error('아이디 잠금: 이름과 생년월일 잠금은 그대로 ' || x, pg_temp.set_own('child2', x), 'P0001')
  from unnest(array['name = ''바꾼이름''', 'birth_date = date ''2001-01-01''']) x;
update public.profiles set gender = '여' where id = pg_temp.id('child2');
select pg_temp.expect_error('아이디 잠금: 성별 잠금은 그대로', pg_temp.set_own('child2', 'gender = ''남'''), 'P0001');
reset role;
select pg_temp.expect('아이디 잠금: 발급 회원 아이디는 그대로', pg_temp.username_of('child2'), 'wp27BCDE');
select pg_temp.expect('아이디 잠금: 다른 칸은 바뀐다',
  (select school_name from public.profiles where id = pg_temp.id('child2')), '바꾼학교');

select pg_temp.sign_in('ordinary');
set local role authenticated;
update public.profiles set username = 'ordinary-new' where id = pg_temp.id('ordinary');
reset role;
select pg_temp.expect('아이디 잠금: 일반 회원은 바꾼다', pg_temp.username_of('ordinary'), 'ordinary-new');
select pg_temp.sign_in('teacher');
set local role authenticated;
update public.profiles set username = 'pa-teacher2' where id = pg_temp.id('teacher');
reset role;
select pg_temp.expect('아이디 잠금: 발급 행이 없는 선생님은 바꾼다', pg_temp.username_of('teacher'), 'pa-teacher2');

select pg_temp.sign_in('dup', 'service_role');
set local role service_role;
update public.profiles set username = 'wp27BCDE' where id = pg_temp.id('child2');
reset role;
select pg_temp.expect('아이디 잠금: service_role 은 바꾼다', pg_temp.username_of('child2'), 'wp27BCDE');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true),
  set_config('request.jwt.claim.role', '', true);

-- ---------------------------------------------------------------------
-- 프로필 삭제
-- ---------------------------------------------------------------------
delete from public.profiles where id = pg_temp.id('kid');
select pg_temp.expect('삭제: 발급 행도 지워진다',
  (select count(*) from public.issued_accounts where profile_id = pg_temp.id('kid')), 0::bigint);

-- ---------------------------------------------------------------------
-- 한 가족: 자녀 둘, 학부모 하나. 서버(issued-account/family.ts)가 하는 순서를 service_role 로 따라 한다.
-- ---------------------------------------------------------------------
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
values ('PBPPPPPP', 'ia-premium', '서울', '학원', 'B', 'Asia/Kathmandu', 2026);
update public.tenants set product_kind = '프리미엄' where code = 'PBPPPPPP';
insert into fx select 'P', id from public.tenants where code = 'PBPPPPPP';
insert into public.classes (tenant_id, school_year, grade, group_id, name) values (pg_temp.id('P'), 2026, null, null, 'C1');
insert into fx select 'C1', id from public.classes where tenant_id = pg_temp.id('P');
with t as (
  insert into public.teachers (tenant_id, name, phone, role) values (pg_temp.id('P'), '시험컨설턴트', '01000000009', 'homeroom') returning id
)
insert into public.teacher_class_assignments (teacher_id, tenant_id, class_id)
select t.id, pg_temp.id('P'), pg_temp.id('C1') from t;

insert into public.admin_members (profile_id, status) values (pg_temp.id('admin'), 'active');
-- 권한 항목은 데이터라 로컬과 CI 에는 없다.
insert into public.admin_resources (key, group_title, label) values ('members', '회원', '회원') on conflict (key) do nothing;
insert into public.admin_member_permissions (profile_id, resource_key, level) values (pg_temp.id('admin'), 'members', 'edit');

select pg_temp.mk_auth('fmom', 'wp27mmmm@issued.test.local'), pg_temp.mk_auth('f1', 'wp27nnnn@issued.test.local'),
  pg_temp.mk_auth('f2', 'wp27pppp@issued.test.local'), pg_temp.mk_auth('fmom2', 'wp27qqqq@issued.test.local');
select pg_temp.issue('fmom', 'wp27MMMM', 'parent', '시험가족학부모', '01000008001');
select pg_temp.issue('f1', 'wp27NNNN', 'student', '시험가족첫째', null, '01000008001');
select pg_temp.issue('f2', 'wp27PPPP', 'student', '시험가족둘째', null, '01000008001');

create function pg_temp.designate_sql(p_k text) returns text
language sql as $$
  select format('select public.fn_premium_designate(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, null, %L, false, true)',
    pg_temp.id('admin'), '203.0.113.7', pg_temp.id(p_k), pg_temp.id('P'), pg_temp.id('C1'), '고1',
    public.fn_local_date(now(), 'Asia/Kathmandu'), public.fn_local_date(now(), 'Asia/Kathmandu') + 30,
    'Asia/Kathmandu', '01000008001', pg_temp.id('fmom'))
$$;
do $$
declare
  v_k text;
  v_sql text;
begin
  foreach v_k in array array['f1', 'f2'] loop
    v_sql := pg_temp.designate_sql(v_k);
    set local role service_role;
    insert into public.parent_child_links (parent_id, student_id, status, responded_at)
    values (pg_temp.id('fmom'), pg_temp.id(v_k), 'approved', now());
    execute v_sql;
    reset role;
  end loop;
end $$;

select pg_temp.expect('가족: 승인 연결 둘',
  (select count(*) from public.parent_child_links where parent_id = pg_temp.id('fmom') and status = 'approved'), 2::bigint);
select pg_temp.expect('가족: 계약 학부모가 같은 지정 둘',
  (select count(*) from public.premium_designations where contract_parent_id = pg_temp.id('fmom') and released_at is null), 2::bigint);
select pg_temp.expect('가족: 자녀의 phone 은 계속 비어 있다',
  (select count(*) from public.profiles where id in (pg_temp.id('f1'), pg_temp.id('f2')) and phone is null and tenant_id = pg_temp.id('P')), 2::bigint);
select pg_temp.expect_error('가족: 다시 지정은 WC192', pg_temp.designate_sql('f1'), 'WC192');

-- 도중에 끊긴 뒤 학부모를 다시 발급해도 아무것도 늘지 않는다.
select pg_temp.expect_error('가족: 학부모 다시 발급은 거절',
  pg_temp.issue_sql('fmom2', 'wp27QQQQ', 'parent', '시험가족학부모', '01000008001'), 'WC199');
select pg_temp.expect('가족: 거절 뒤 남은 행 없음', pg_temp.written('fmom2'), 0::bigint);


-- ---------------------------------------------------------------------
-- 행위자: 회원이 있으면 그 사람, 회원 계정이 없는 uwellnow 직원의 작업(p_actor, p_ip 둘 다 null)은 uwellnow.
-- IP 가 있는 요청에서 사람이 비면 CHECK 가 거절한다.
-- ---------------------------------------------------------------------
create function pg_temp.actor_of(p_action text, p_k text) returns text
language sql as $$
  select concat_ws('|', coalesce(l.profile_id::text, '-'), coalesce(l.actor_email, '-'), coalesce(l.actor_login_id, '-'), l.actor_kind)
    from public.admin_access_logs l
   where l.action = p_action and l.target_id = pg_temp.id(p_k)
   order by l.created_at desc, l.id desc limit 1
$$;
-- 행위자 자리를 바꾼 문장. p_new 는 'null, null,' 처럼 적는다.
create function pg_temp.as_actor(p_sql text, p_new text) returns text
language sql as $$ select replace(p_sql, format('%L, %L,', pg_temp.id('admin'), '203.0.113.7'), p_new) $$;
create function pg_temp.reissue_sql(p_login text) returns text
language sql as $$
  select format('select public.fn_issued_account_reissue(%L, %L, %L, %L, now() + interval ''14 days'')',
    pg_temp.id('admin'), '203.0.113.7', p_login, 'hash-again')
$$;
create function pg_temp.run(p_sql text) returns void
language plpgsql as $$ begin execute p_sql; end $$;

select pg_temp.expect('행위자 있음: 발급', pg_temp.actor_of('account_issue', 'f1'), pg_temp.id('admin')::text || '|ia-admin@test.local|-|hq');
select pg_temp.run(pg_temp.reissue_sql('wp27NNNN'));
select pg_temp.expect('행위자 있음: 다시 발급', pg_temp.actor_of('account_reissue', 'f1'), pg_temp.id('admin')::text || '|ia-admin@test.local|-|hq');
select pg_temp.expect('행위자 있음: 지정', pg_temp.actor_of('premium_designate', 'f1'), pg_temp.id('admin')::text || '|ia-admin@test.local|-|hq');

select pg_temp.mk_auth('anon1', 'wp27rrrr@issued.test.local'), pg_temp.mk_auth('anon2', 'wp27ssss@issued.test.local');
select pg_temp.run(pg_temp.as_actor(pg_temp.issue_sql('anon1', 'wp27RRRR', 'student', '시험무인', null, '01000008001'), 'null, null,'));
select pg_temp.expect('행위자 없음: 발급', pg_temp.actor_of('account_issue', 'anon1'), '-|-|uwellnow|hq');
select pg_temp.run(pg_temp.as_actor(pg_temp.reissue_sql('wp27RRRR'), 'null, null,'));
select pg_temp.expect('행위자 없음: 다시 발급', pg_temp.actor_of('account_reissue', 'anon1'), '-|-|uwellnow|hq');
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values (pg_temp.id('fmom'), pg_temp.id('anon1'), 'approved', now());
select pg_temp.run(pg_temp.as_actor(pg_temp.designate_sql('anon1'), 'null, null,'));
select pg_temp.expect('행위자 없음: 지정', pg_temp.actor_of('premium_designate', 'anon1'), '-|-|uwellnow|hq');

select pg_temp.expect_error('IP 만 있음: 발급 거절',
  pg_temp.as_actor(pg_temp.issue_sql('anon2', 'wp27SSSS', 'student', '시험거절', null, '01000008001'), 'null, ''203.0.113.7'','), '23514');
select pg_temp.expect('IP 만 있음: 발급 거절 뒤 남은 행 없음', pg_temp.written('anon2'), 0::bigint);
update public.issued_accounts set temp_password_hash = 'hash-keep' where profile_id = pg_temp.id('f2');
select pg_temp.expect_error('IP 만 있음: 다시 발급 거절', pg_temp.as_actor(pg_temp.reissue_sql('wp27PPPP'), 'null, ''203.0.113.7'','), '23514');
select pg_temp.expect('IP 만 있음: 다시 발급 거절은 해시를 둔다', pg_temp.hash_of('f2'), 'hash-keep');
select pg_temp.run(pg_temp.issue_sql('anon2', 'wp27SSSS', 'student', '시험거절', null, '01000008001'));
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values (pg_temp.id('fmom'), pg_temp.id('anon2'), 'approved', now());
select pg_temp.expect_error('IP 만 있음: 지정 거절', pg_temp.as_actor(pg_temp.designate_sql('anon2'), 'null, ''203.0.113.7'','), '23514');
select pg_temp.expect('IP 만 있음: 지정 거절 뒤 지정 없음',
  (select count(*) from public.premium_designations where student_id = pg_temp.id('anon2')), 0::bigint);

select pg_temp.expect('세 함수의 security definer 와 search_path 는 그대로',
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=public, pg_temp']) from pg_proc p
    where p.proname in ('fn_issue_account', 'fn_issued_account_reissue', 'fn_premium_audit')), true);

rollback;
