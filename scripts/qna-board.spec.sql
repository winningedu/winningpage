-- =====================================================================
-- 온라인문의 게시판 SQL 스펙(20261204070352_qna_board.sql)
--   fn_qna_create_post: 회원별 시간당 5건(WC111), 첨부 연결(남의 것, 23시간 지난 것, 버린 것은 WC112),
--     연결 뒤 글당 5개 30MB(WC113), 실패하면 글이 남지 않는다
--   fn_qna_update_post: 답변 뒤, 가린 글, 삭제 글, 상태가 바뀐 도입 문의는 WC114. 비밀글과 숨김 글은 고친다.
--     빼기와 연결 뒤 세기, 제목만 고치면 붙은 첨부는 그대로, 뺀 첨부와 다른 글 첨부는 다시 붙지 않는다
--   표: check, profiles 삭제 뒤 set null, 첨부가 있는 글은 지우지 못한다(no action), updated_at 트리거, 권한
--
-- 실행: psql "$db_url" -v ON_ERROR_STOP=1 -f scripts/qna-board.spec.sql (CI db-migrations-ci.yml)
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터진다.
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

create function pg_temp.expect_error(t text, stmt text, want_state text) returns void
language plpgsql as $$
begin
  execute stmt;
  raise exception '[FAIL] %: 오류 없이 끝났다', t;
exception when others then
  if sqlstate is distinct from want_state then
    raise exception '[FAIL] %: sqlstate %, want % (%)', t, sqlstate, want_state, sqlerrm;
  end if;
  raise notice '[PASS] % (%)', t, want_state;
end $$;

create function pg_temp.mk_member(p_email text) returns uuid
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
  values (v_id, p_email, 'user', p_email, 'student', 'Asia/Seoul');
  return v_id;
end $$;

-- 대기 첨부 하나. 크기는 바이트.
create function pg_temp.mk_upload(p_owner uuid, p_bytes bigint) returns uuid
language sql as $$
  insert into public.qna_attachments (owner_id, path, original_name, mime, byte_size)
  values (p_owner, gen_random_uuid()::text || '.pdf', 'a.pdf', 'application/pdf', p_bytes)
  returning id;
$$;

-- 이용 문의 등록. 첨부 id 목록을 받는다.
create function pg_temp.post_usage(p_author uuid, p_ids uuid[]) returns uuid
language sql as $$
  select (public.fn_qna_create_post(p_author, '작성자', null, 'usage', '제목', '본문', true, null, null, null, null, p_ids)).id;
$$;

create function pg_temp.post_count(p_author uuid) returns text
language sql as $$
  select count(*)::text from public.qna_posts where author_id = p_author;
$$;

create function pg_temp.attached(p_post uuid) returns text
language sql as $$
  select count(*)::text from public.qna_attachments where post_id = p_post and detached_at is null;
$$;

create temp table fx (k text primary key, v uuid);
insert into fx values ('a', pg_temp.mk_member('a@qna-spec.test'));
insert into fx values ('b', pg_temp.mk_member('b@qna-spec.test'));
insert into fx values ('c', pg_temp.mk_member('c@qna-spec.test'));
insert into fx values ('admin', pg_temp.mk_member('admin@qna-spec.test'));

-- ---------------------------------------------------------------------
-- 1) 등록: 유형별 처음 상태, 사본 칸, 첨부 연결
-- ---------------------------------------------------------------------
insert into fx values ('up1', pg_temp.mk_upload((select v from fx where k = 'a'), 1000));
insert into fx values ('up2', pg_temp.mk_upload((select v from fx where k = 'a'), 2000));
insert into fx values ('p_usage', pg_temp.post_usage((select v from fx where k = 'a'), array[(select v from fx where k = 'up1'), (select v from fx where k = 'up2')]));
select pg_temp.expect_text('이용 문의는 답변대기로 시작한다',
  (select status from public.qna_posts where id = (select v from fx where k = 'p_usage')), 'waiting');
select pg_temp.expect_text('첨부 두 개가 글에 붙는다', pg_temp.attached((select v from fx where k = 'p_usage')), '2');

insert into fx values ('p_intro', (public.fn_qna_create_post((select v from fx where k = 'b'), '작성자', '위닝고', 'intro', '도입', '본문', false, '위닝고', 'school', '담당자', 30, null)).id);
select pg_temp.expect_text('도입 문의는 접수로 시작하고 도입 칸과 소속 사본이 들어간다',
  (select status || ',' || org_name || ',' || org_type || ',' || contact_name || ',' || expected_users || ',' || author_org from public.qna_posts where id = (select v from fx where k = 'p_intro')),
  'received,위닝고,school,담당자,30,위닝고');

-- ---------------------------------------------------------------------
-- 2) 등록 첨부 검사: 실패하면 글이 남지 않는다
-- ---------------------------------------------------------------------
insert into fx values ('up_b', pg_temp.mk_upload((select v from fx where k = 'b'), 1000));
select pg_temp.expect_error('남의 첨부는 붙지 않는다',
  format('select pg_temp.post_usage(%L, array[%L]::uuid[])', (select v from fx where k = 'c'), (select v from fx where k = 'up_b')), 'WC112');

insert into fx values ('up_old', pg_temp.mk_upload((select v from fx where k = 'c'), 1000));
update public.qna_attachments set created_at = now() - interval '24 hours' where id = (select v from fx where k = 'up_old');
select pg_temp.expect_error('24시간 지난 대기 첨부는 붙지 않는다',
  format('select pg_temp.post_usage(%L, array[%L]::uuid[])', (select v from fx where k = 'c'), (select v from fx where k = 'up_old')), 'WC112');

insert into fx values ('up_disc', pg_temp.mk_upload((select v from fx where k = 'c'), 1000));
update public.qna_attachments set discarded_at = now() where id = (select v from fx where k = 'up_disc');
select pg_temp.expect_error('버린 첨부는 붙지 않는다',
  format('select pg_temp.post_usage(%L, array[%L]::uuid[])', (select v from fx where k = 'c'), (select v from fx where k = 'up_disc')), 'WC112');

select pg_temp.expect_error('다른 글에 이미 붙은 첨부는 붙지 않는다',
  format('select pg_temp.post_usage(%L, array[%L]::uuid[])', (select v from fx where k = 'a'), (select v from fx where k = 'up1')), 'WC112');

select pg_temp.expect_error('6번째 첨부는 거절한다',
  format('select pg_temp.post_usage(%L, array[%s]::uuid[])', (select v from fx where k = 'c'),
    (select string_agg(quote_literal(pg_temp.mk_upload((select v from fx where k = 'c'), 1000)), ',') from generate_series(1, 6))), 'WC113');

select pg_temp.expect_error('합계 30MB 를 넘으면 거절한다',
  format('select pg_temp.post_usage(%L, array[%L, %L]::uuid[])', (select v from fx where k = 'c'),
    pg_temp.mk_upload((select v from fx where k = 'c'), 31457280), pg_temp.mk_upload((select v from fx where k = 'c'), 1)), 'WC113');

select pg_temp.expect_text('실패한 등록은 글을 남기지 않는다', pg_temp.post_count((select v from fx where k = 'c')), '0');
select pg_temp.expect_text('실패한 등록은 첨부를 붙이지 않는다',
  (select count(*)::text from public.qna_attachments where owner_id = (select v from fx where k = 'c') and post_id is not null), '0');

insert into fx values ('p_full', pg_temp.post_usage((select v from fx where k = 'c'),
  array[pg_temp.mk_upload((select v from fx where k = 'c'), 31457275), pg_temp.mk_upload((select v from fx where k = 'c'), 1), pg_temp.mk_upload((select v from fx where k = 'c'), 1), pg_temp.mk_upload((select v from fx where k = 'c'), 1), pg_temp.mk_upload((select v from fx where k = 'c'), 1)]));
select pg_temp.expect_text('5개, 딱 30MB 는 받는다', pg_temp.attached((select v from fx where k = 'p_full')), '5');

-- ---------------------------------------------------------------------
-- 3) 등록 횟수: 최근 1시간 글이 이미 5건이면(삭제 글 포함) 6번째를 거절한다
-- ---------------------------------------------------------------------
select pg_temp.post_usage((select v from fx where k = 'b'), null) from generate_series(1, 4);
update public.qna_posts set deleted_at = now() where author_id = (select v from fx where k = 'b') and kind = 'usage';
select pg_temp.expect_error('6번째 글은 WC111',
  format('select pg_temp.post_usage(%L, null)', (select v from fx where k = 'b')), 'WC111');
select pg_temp.expect_text('거절된 글은 남지 않는다', pg_temp.post_count((select v from fx where k = 'b')), '5');
update public.qna_posts set created_at = now() - interval '61 minutes' where id = (select v from fx where k = 'p_intro');
select pg_temp.expect_text('1시간 지난 글은 세지 않는다',
  (select count(*)::text from (select pg_temp.post_usage((select v from fx where k = 'b'), null)) s), '1');
select pg_temp.expect_error('작성자가 없으면 22023',
  $q$select public.fn_qna_create_post(null, '작성자', null, 'usage', '제목', '본문', true, null, null, null, null, null)$q$, '22023');

-- ---------------------------------------------------------------------
-- 4) 수정: 제목만 고치면 붙은 첨부는 그대로, 빼기와 연결 뒤 센다
-- ---------------------------------------------------------------------
select public.fn_qna_update_post((select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), '고친 제목', '본문', true, null, null, null, null,
  array[(select v from fx where k = 'up1'), (select v from fx where k = 'up2')]);
select pg_temp.expect_text('제목만 고친 수정 뒤 붙은 첨부 수 그대로',
  (select title || ',' || pg_temp.attached(id) from public.qna_posts where id = (select v from fx where k = 'p_usage')), '고친 제목,2');

insert into fx values ('up3', pg_temp.mk_upload((select v from fx where k = 'a'), 3000));
select public.fn_qna_update_post((select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), '고친 제목', '본문', true, null, null, null, null,
  array[(select v from fx where k = 'up2'), (select v from fx where k = 'up3')]);
select pg_temp.expect_text('빼기와 연결 뒤 붙은 첨부',
  (select string_agg(byte_size::text, ',' order by byte_size) from public.qna_attachments where post_id = (select v from fx where k = 'p_usage') and detached_at is null), '2000,3000');
select pg_temp.expect_text('뺀 첨부는 행이 남고 detached_at 이 찍힌다',
  (select (post_id = (select v from fx where k = 'p_usage'))::text || ',' || (detached_at is not null)::text from public.qna_attachments where id = (select v from fx where k = 'up1')), 'true,true');

select pg_temp.expect_error('뺀 첨부를 목록에 다시 넣으면 거절한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, null, null, null, null, array[%L, %L, %L]::uuid[])',
    (select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), '고친 제목', '본문',
    (select v from fx where k = 'up1'), (select v from fx where k = 'up2'), (select v from fx where k = 'up3')), 'WC112');
select pg_temp.expect_error('다른 글의 첨부를 목록에 넣으면 거절한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, null, null, null, null, array[%L]::uuid[])',
    (select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), '고친 제목', '본문', (select v from fx where k = 'up_b')), 'WC112');
select pg_temp.expect_text('실패한 수정은 아무것도 바꾸지 않는다',
  (select string_agg(byte_size::text, ',' order by byte_size) from public.qna_attachments where post_id = (select v from fx where k = 'p_usage') and detached_at is null), '2000,3000');

select pg_temp.expect_error('수정으로 6번째 첨부를 붙이면 거절한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, null, null, null, null, array[%L, %L, %s]::uuid[])',
    (select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), '고친 제목', '본문',
    (select v from fx where k = 'up2'), (select v from fx where k = 'up3'),
    (select string_agg(quote_literal(pg_temp.mk_upload((select v from fx where k = 'a'), 1000)), ',') from generate_series(1, 4))), 'WC113');

select public.fn_qna_update_post((select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), '고친 제목', '본문', false, null, null, null, null, array[]::uuid[]);
select pg_temp.expect_text('빈 목록이면 모두 빼고 비밀글도 끈다',
  (select pg_temp.attached(id) || ',' || is_secret::text from public.qna_posts where id = (select v from fx where k = 'p_usage')), '0,false');

-- 비밀글, 숨긴 글은 고친다
update public.qna_posts set is_secret = true, hidden_at = now(), hidden_by = (select v from fx where k = 'admin') where id = (select v from fx where k = 'p_usage');
select public.fn_qna_update_post((select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), '숨긴 뒤 수정', '본문', true, null, null, null, null, null);
select pg_temp.expect_text('비밀글, 숨긴 글 수정은 된다',
  (select title from public.qna_posts where id = (select v from fx where k = 'p_usage')), '숨긴 뒤 수정');

select pg_temp.expect_error('남의 글은 고치지 못한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, null, null, null, null, null)',
    (select v from fx where k = 'p_usage'), (select v from fx where k = 'b'), 'x', 'x'), 'WC114');

-- 가린 글
update public.qna_posts set redacted_at = now(), redacted_by = (select v from fx where k = 'admin'), original_title = title, original_body = body, body = '가린 본문' where id = (select v from fx where k = 'p_usage');
select pg_temp.expect_error('가린 글은 고치지 못한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, null, null, null, null, null)',
    (select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), 'x', 'x'), 'WC114');
select pg_temp.expect_text('가린 글 수정 0행',
  (select body from public.qna_posts where id = (select v from fx where k = 'p_usage')), '가린 본문');

-- 답변 뒤
update public.qna_posts set redacted_at = null where id = (select v from fx where k = 'p_usage');
update public.qna_posts set answer_body = '답변', answered_at = now(), answered_by = (select v from fx where k = 'admin'), status = 'answered' where id = (select v from fx where k = 'p_usage');
select pg_temp.expect_error('답변 뒤에는 고치지 못한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, null, null, null, null, null)',
    (select v from fx where k = 'p_usage'), (select v from fx where k = 'a'), 'x', 'x'), 'WC114');
select pg_temp.expect_text('답변 뒤 수정 0행',
  (select title from public.qna_posts where id = (select v from fx where k = 'p_usage')), '숨긴 뒤 수정');

-- 도입 문의: 접수일 때만 고치고 kind 는 그대로, 상담중이면 거절
insert into fx values ('p_intro2', (public.fn_qna_create_post((select v from fx where k = 'a'), '작성자', null, 'intro', '도입', '본문', true, '기관', 'company', '담당', 3, null)).id);
select public.fn_qna_update_post((select v from fx where k = 'p_intro2'), (select v from fx where k = 'a'), '도입 수정', '본문', true, '새 기관', 'group', '새 담당', 7, null);
select pg_temp.expect_text('도입 칸 수정',
  (select kind || ',' || org_name || ',' || org_type || ',' || contact_name || ',' || expected_users from public.qna_posts where id = (select v from fx where k = 'p_intro2')), 'intro,새 기관,group,새 담당,7');
update public.qna_posts set status = 'consulting' where id = (select v from fx where k = 'p_intro2');
select pg_temp.expect_error('상담중인 도입 문의는 고치지 못한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, %L, %L, %L, 7, null)',
    (select v from fx where k = 'p_intro2'), (select v from fx where k = 'a'), 'x', 'x', '기관', 'group', '담당'), 'WC114');

-- 삭제 글
insert into fx values ('p_del', pg_temp.post_usage((select v from fx where k = 'a'), null));
update public.qna_posts set deleted_at = now() where id = (select v from fx where k = 'p_del');
select pg_temp.expect_error('삭제한 글은 고치지 못한다',
  format('select public.fn_qna_update_post(%L, %L, %L, %L, true, null, null, null, null, null)',
    (select v from fx where k = 'p_del'), (select v from fx where k = 'a'), 'x', 'x'), 'WC114');

-- ---------------------------------------------------------------------
-- 5) 표 규칙
-- ---------------------------------------------------------------------
select pg_temp.expect_error('이용 문의에 도입 칸을 넣으면 23514',
  format('update public.qna_posts set org_name = %L where id = %L', '기관', (select v from fx where k = 'p_del')), '23514');
select pg_temp.expect_error('이용 문의에 도입 상태를 넣으면 23514',
  format('update public.qna_posts set status = %L where id = %L', 'received', (select v from fx where k = 'p_del')), '23514');
select pg_temp.expect_error('이용 문의를 답변 없이 답변완료로 두면 23514',
  format('update public.qna_posts set status = %L where id = %L', 'answered', (select v from fx where k = 'p_del')), '23514');
select pg_temp.expect_error('답변 본문 없이 답변 시각만 두면 23514',
  format('update public.qna_posts set answered_at = now(), status = %L where id = %L', 'answered', (select v from fx where k = 'p_del')), '23514');
select pg_temp.expect_error('101자 제목은 23514',
  format('update public.qna_posts set title = repeat(%L, 101) where id = %L', '가', (select v from fx where k = 'p_del')), '23514');
select pg_temp.expect_error('3001자 본문은 23514',
  format('update public.qna_posts set body = repeat(%L, 3001) where id = %L', '가', (select v from fx where k = 'p_del')), '23514');
select pg_temp.expect_error('예상 인원 0 은 23514',
  format('update public.qna_posts set expected_users = 0 where id = %L', (select v from fx where k = 'p_intro2')), '23514');

-- updated_at 은 모든 쓰기에서 바뀐다(트랜잭션 안이라 과거로 돌려 놓고 본다)
update public.qna_posts set updated_at = now() - interval '1 day' where id = (select v from fx where k = 'p_intro2');
select pg_temp.expect_text('updated_at 트리거',
  (select (updated_at = now())::text from public.qna_posts where id = (select v from fx where k = 'p_intro2')), 'true');

-- 첨부가 있는 글은 지우지 못한다(크론이 첨부부터 지운다)
select pg_temp.expect_error('첨부 행이 있는 글 삭제는 23503',
  format('delete from public.qna_posts where id = %L', (select v from fx where k = 'p_full')), '23503');

-- 계정이 지워지면 글과 첨부는 남고 작성자와 처리자 칸이 null 이 된다
update public.qna_posts set admin_memo = '메모', assignee_id = (select v from fx where k = 'admin') where id = (select v from fx where k = 'p_intro2');
delete from public.profiles where id in ((select v from fx where k = 'a'), (select v from fx where k = 'admin'));
select pg_temp.expect_text('profiles 삭제 뒤 글',
  (select coalesce(author_id::text, 'null') || ',' || coalesce(answered_by::text, 'null') || ',' || coalesce(hidden_by::text, 'null') || ',' || author_name from public.qna_posts where id = (select v from fx where k = 'p_usage')),
  'null,null,null,작성자');
select pg_temp.expect_text('profiles 삭제 뒤 담당자',
  (select coalesce(assignee_id::text, 'null') from public.qna_posts where id = (select v from fx where k = 'p_intro2')), 'null');
select pg_temp.expect_text('profiles 삭제 뒤 첨부 소유자',
  (select coalesce(owner_id::text, 'null') from public.qna_attachments where id = (select v from fx where k = 'up1')), 'null');

-- ---------------------------------------------------------------------
-- 5b) 제목 검색 누출: 목록 API(apps/api/_routes/qna/posts.ts)가 만드는 조건과 같다.
--   삭제 글 제외, (잠기지 않은 글 또는 본인 글) 이면서 제목 ilike. 비회원은 본인 조건이 없다.
-- ---------------------------------------------------------------------
create function pg_temp.mk_title_post(p_author uuid, p_title text, p_secret boolean, p_hidden boolean) returns void
language sql as $$
  insert into public.qna_posts (author_id, author_name, kind, title, body, is_secret, status, hidden_at)
  values (p_author, '작성자', 'etc', p_title, '본문', p_secret, 'waiting', case when p_hidden then now() end);
$$;

create function pg_temp.search_titles(p_uid uuid, p_word text) returns text
language sql as $$
  select coalesce(string_agg(title, ',' order by title), '')
  from public.qna_posts
  where deleted_at is null
    and ((is_secret = false and hidden_at is null) or (p_uid is not null and author_id = p_uid))
    and title ilike '%' || p_word || '%';
$$;

select pg_temp.mk_title_post((select v from fx where k = 'b'), '검색열쇠 b 비밀글', true, false);
select pg_temp.mk_title_post((select v from fx where k = 'c'), '검색열쇠 c 비밀글', true, false);
select pg_temp.mk_title_post((select v from fx where k = 'c'), '검색열쇠 c 숨김글', false, true);
select pg_temp.mk_title_post((select v from fx where k = 'c'), '검색열쇠 c 공개글', false, false);

select pg_temp.expect_text('검색: 회원 b 는 본인 비밀글과 남의 공개글만 찾는다',
  pg_temp.search_titles((select v from fx where k = 'b'), '검색열쇠'), '검색열쇠 b 비밀글,검색열쇠 c 공개글');
select pg_temp.expect_text('검색: 남의 비밀글 제목 낱말은 아무것도 돌려주지 않는다',
  pg_temp.search_titles((select v from fx where k = 'b'), 'c 비밀'), '');
select pg_temp.expect_text('검색: 남의 숨김글 제목 낱말은 아무것도 돌려주지 않는다',
  pg_temp.search_titles((select v from fx where k = 'b'), 'c 숨김'), '');
select pg_temp.expect_text('검색: 비회원은 공개글만 찾는다',
  pg_temp.search_titles(null, '검색열쇠'), '검색열쇠 c 공개글');

-- ---------------------------------------------------------------------
-- 6) 권한: anon, authenticated 는 표와 함수에 닿지 않는다
-- ---------------------------------------------------------------------
select pg_temp.expect_text('anon, authenticated 표 권한',
  (
    select string_agg(t || ':' || r || ':' || p || '=' || has_table_privilege(r, 'public.' || t, p)::text, ',' order by t, r, p)
    from unnest(array['qna_posts', 'qna_attachments']) t, unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p
  ),
  'qna_attachments:anon:delete=false,qna_attachments:anon:insert=false,qna_attachments:anon:select=false,qna_attachments:anon:update=false,qna_attachments:authenticated:delete=false,qna_attachments:authenticated:insert=false,qna_attachments:authenticated:select=false,qna_attachments:authenticated:update=false,qna_posts:anon:delete=false,qna_posts:anon:insert=false,qna_posts:anon:select=false,qna_posts:anon:update=false,qna_posts:authenticated:delete=false,qna_posts:authenticated:insert=false,qna_posts:authenticated:select=false,qna_posts:authenticated:update=false');
select pg_temp.expect_text('service_role 표 권한',
  (
    select string_agg(t || ':' || p || '=' || has_table_privilege('service_role', 'public.' || t, p)::text, ',' order by t, p)
    from unnest(array['qna_posts', 'qna_attachments']) t, unnest(array['select', 'insert', 'update', 'delete']) p
  ),
  'qna_attachments:delete=true,qna_attachments:insert=true,qna_attachments:select=true,qna_attachments:update=true,qna_posts:delete=true,qna_posts:insert=true,qna_posts:select=true,qna_posts:update=true');
select pg_temp.expect_text('시퀀스 권한',
  (
    select string_agg(r || '=' || has_sequence_privilege(r, 'public.qna_posts_number_seq', 'usage')::text, ',' order by r)
    from unnest(array['anon', 'authenticated']) r
  ),
  'anon=false,authenticated=false');
select pg_temp.expect_text('정의자 함수 실행 권한',
  (
    select string_agg(f || ':' || r || '=' || has_function_privilege(r, f, 'execute')::text, ',' order by f, r)
    from unnest(array[
      'public.fn_qna_create_post(uuid, text, text, text, text, text, boolean, text, text, text, integer, uuid[])',
      'public.fn_qna_update_post(uuid, uuid, text, text, boolean, text, text, text, integer, uuid[])'
    ]) f, unnest(array['anon', 'authenticated', 'service_role']) r
  ),
  'public.fn_qna_create_post(uuid, text, text, text, text, text, boolean, text, text, text, integer, uuid[]):anon=false,public.fn_qna_create_post(uuid, text, text, text, text, text, boolean, text, text, text, integer, uuid[]):authenticated=false,public.fn_qna_create_post(uuid, text, text, text, text, text, boolean, text, text, text, integer, uuid[]):service_role=true,public.fn_qna_update_post(uuid, uuid, text, text, boolean, text, text, text, integer, uuid[]):anon=false,public.fn_qna_update_post(uuid, uuid, text, text, boolean, text, text, text, integer, uuid[]):authenticated=false,public.fn_qna_update_post(uuid, uuid, text, text, boolean, text, text, text, integer, uuid[]):service_role=true');

rollback;
