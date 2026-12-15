-- =====================================================================
-- 환불 신청 관리자 메모 SQL 스펙 (REV-02-1#2.4, 2.6)
--   refund_requests.admin_memo 는 브라우저(anon, authenticated)가 읽지도 쓰지도 못한다. 학생, 학부모, 관리자 계정 모두 같다.
--   브라우저가 부를 수 있는 함수의 반환 행과 쓰기 인자로도 새지 않는다. 길이는 2000자까지다.
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/security-refund-memo.spec.sql
--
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

-- sql 을 실행해 나는 SQLSTATE. 오류가 없으면 'ok'.
create function pg_temp.state_of(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

grant execute on function pg_temp.expect_text(text, text, text) to authenticated, anon, service_role;
grant execute on function pg_temp.state_of(text) to authenticated, anon, service_role;

-- auth.uid(), auth.role() 시뮬레이션.
create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.mk_user(p_id uuid, p_email text, p_member_type text) returns void
language plpgsql as $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (p_id, p_email, 'user', p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type, name = excluded.name;
end $$;

-- 학부모 P, 학생 S, 환불 처리 수정 권한이 있는 관리자 A.
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e001', 'rm-parent@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e002', 'rm-student@t.local', 'student');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e004', 'rm-admin@t.local', 'teacher');

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000e002', 'approved', now());

insert into public.admin_resources (key, group_title, label)
values ('refundRequests', 'rm-spec', '환불 처리')
on conflict (key) do nothing;
insert into public.admin_members (profile_id, status)
values ('00000000-0000-0000-0000-00000000e004', 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
values ('00000000-0000-0000-0000-00000000e004', 'refundRequests', 'edit');

-- 학부모가 결제한 주문.
create function pg_temp.mk_order(p_id text, p_status text, p_raw jsonb default null) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    paid_at, raw, student_profile_id, parent_profile_id,
    approval_status, requested_at, responded_at, approval_method
  ) values (
    p_id, '00000000-0000-0000-0000-00000000e001', p_status, p_id, 40000, 0, 40000, 'rm-spec@test.local',
    case when p_status = 'paid' then now() end, p_raw,
    '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
    'approved', now(), now(), 'parent_pays'
  );
end $$;

create temp table ids (k text, id bigint);
grant select on ids to authenticated, anon, service_role;

-- 학생이 낸 신청(학부모 승인 대기)에 관리자 메모가 적혀 있다.
select pg_temp.mk_order('rm-pending', 'paid');
with r as (
  insert into public.refund_requests (
    user_id, order_id, amount, status, student_profile_id, parent_profile_id, requested_by,
    approval_status, admin_memo
  ) values (
    '00000000-0000-0000-0000-00000000e002', 'rm-pending', 40000, 'reviewing',
    '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-00000000e002', 'requested', '운영팀 메모'
  ) returning id
)
insert into ids select 'pending', id from r;

-- 닫힌 주문의 가상계좌 입금으로 생긴 시스템 신청 둘(승인 상태)에도 메모가 있다.
create function pg_temp.mk_system(p_order_id text) returns bigint
language plpgsql as $$
declare v_id bigint;
begin
  perform pg_temp.mk_order(p_order_id, 'canceled', '{"virtualAccount": {"bank": "신한"}}'::jsonb);
  update public.orders set approval_status = 'rejected', reject_reason = '거절' where id = p_order_id;
  select r.id into v_id from public.fn_open_auto_cancel_refund(
    p_order_id, 'virtual_account_deposit', now(), '가상계좌', 'pk-' || p_order_id, '{}'::jsonb) r;
  update public.refund_requests set admin_memo = '운영팀 메모' where id = v_id;
  return v_id;
end $$;
insert into ids values ('account', pg_temp.mk_system('rm-account')), ('complete', pg_temp.mk_system('rm-complete'));

-- ---------------------------------------------------------------------
-- 브라우저 직접 읽기와 쓰기
-- ---------------------------------------------------------------------
create function pg_temp.browser_checks(p_who text, p_uid uuid) returns void
language plpgsql as $$
begin
  perform pg_temp.as_user(p_uid);
  set local role authenticated;
  perform pg_temp.expect_text(p_who || ': 메모 읽기는 거부',
    pg_temp.state_of('select admin_memo from public.refund_requests'), '42501');
  perform pg_temp.expect_text(p_who || ': 전체 칸 읽기도 거부',
    pg_temp.state_of('select * from public.refund_requests'), '42501');
  perform pg_temp.expect_text(p_who || ': 화면이 읽는 칸은 읽는다',
    pg_temp.state_of('select id, order_id, order_name, amount, gross_amount, reason, status, approval_status, student_profile_id, parent_profile_id, created_at, quote, order_item_ids, terms_version, account_parent_named, created_by_system, refund_bank from public.refund_requests'), 'ok');
  perform pg_temp.expect_text(p_who || ': 메모 수정은 거부',
    pg_temp.state_of($q$update public.refund_requests set admin_memo = '브라우저'$q$), '42501');
  perform pg_temp.expect_text(p_who || ': 메모를 실은 등록은 거부',
    pg_temp.state_of($q$insert into public.refund_requests (admin_memo) values ('브라우저')$q$), '42501');
  perform pg_temp.expect_text(p_who || ': 목록 뷰로도 메모를 읽지 못한다',
    pg_temp.state_of('select admin_memo from public.admin_refund_request_entries'), '42501');
  perform pg_temp.expect_text(p_who || ': 대장 뷰로도 메모를 읽지 못한다',
    pg_temp.state_of('select admin_memo from public.admin_refund_ledger'), '42501');
  reset role;
end $$;

select pg_temp.browser_checks('학부모', '00000000-0000-0000-0000-00000000e001');
select pg_temp.browser_checks('학생', '00000000-0000-0000-0000-00000000e002');
select pg_temp.browser_checks('관리자', '00000000-0000-0000-0000-00000000e004');

set local role anon;
select pg_temp.expect_text('anon: 읽기 거부',
  pg_temp.state_of('select id from public.refund_requests'), '42501');
reset role;

-- ---------------------------------------------------------------------
-- 브라우저가 부를 수 있는 함수
-- ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000e001');
set local role authenticated;
select pg_temp.expect_text('fn_respond_refund: 반환 행에 메모가 없다',
  (public.fn_respond_refund((select id from ids where k = 'pending'), true)).admin_memo, null);
select pg_temp.expect_text('fn_set_system_refund_account: 반환 행에 메모가 없다',
  (public.fn_set_system_refund_account((select id from ids where k = 'account'), '88', '110123456789', '김학부모')).admin_memo, null);
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');
set local role authenticated;
select pg_temp.expect_text('fn_complete_refund: 관리자 계정의 완료 호출은 된다',
  pg_temp.state_of(format('select public.fn_complete_refund(%s, %L)', (select id from ids where k = 'complete'), '브라우저')), 'ok');
reset role;

select pg_temp.expect_text('함수를 거쳐도 저장된 메모는 그대로다',
  (select string_agg(distinct r.admin_memo, ',') from public.refund_requests r where r.id in (select id from ids)), '운영팀 메모');

-- 관리자 계정이 부르는 처리 함수의 반환 행에도 메모가 없다(REV-02-1#2.4). 메모는 관리자 서버 API 로만 읽는다.
select pg_temp.mk_order('rm-flow', 'paid');
update public.orders set payment_key = 'pk-rm-flow' where id = 'rm-flow';
with r as (
  insert into public.refund_requests (
    user_id, order_id, amount, status, student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, admin_memo
  ) values (
    '00000000-0000-0000-0000-00000000e001', 'rm-flow', 40000, 'requested',
    '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-00000000e001', 'approved', now(), '운영팀 메모'
  ) returning id
)
insert into ids select 'flow', id from r;

-- 학부모 명의 계좌의 승인 신청: 현금 환급 시작과 완료 대상이다.
insert into ids values ('cash', pg_temp.mk_system('rm-cash'));
update public.refund_requests set account_parent_named = true where id = (select id from ids where k = 'cash');
insert into ids values ('amount', pg_temp.mk_system('rm-amount'));

create function pg_temp.id_of(p_k text) returns bigint
language sql as $$ select id from ids where k = p_k $$;
grant execute on function pg_temp.id_of(text) to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');
set local role authenticated;
select pg_temp.expect_text('fn_admin_transition_refund: 반환 행에 메모가 없다',
  (public.fn_admin_transition_refund(pg_temp.id_of('flow'), 'start_review')).admin_memo, null);
select pg_temp.expect_text('fn_admin_transition_refund 승인: 반환 행에 메모가 없다',
  (public.fn_admin_transition_refund(pg_temp.id_of('flow'), 'approve')).admin_memo, null);
select pg_temp.expect_text('fn_set_refund_amount: 반환 행에 메모가 없다',
  (public.fn_set_refund_amount(pg_temp.id_of('flow'), 30000, '조정 사유', false, null)).admin_memo, null);
select pg_temp.expect_text('fn_start_cash_refund: 반환 행에 메모가 없다',
  (public.fn_start_cash_refund(pg_temp.id_of('cash'), '88', '110123456789', '김학부모')).admin_memo, null);
select pg_temp.expect_text('fn_complete_cash_refund: 반환 행에 메모가 없다',
  (public.fn_complete_cash_refund(pg_temp.id_of('cash'), '이체 확인')).admin_memo, null);
select pg_temp.expect_text('fn_complete_refund: 반환 행에 메모가 없다',
  (public.fn_complete_refund(pg_temp.id_of('amount'))).admin_memo, null);
reset role;

-- 브라우저가 부를 수 있고 신청 행을 돌려주는 함수는 모두 메모를 비운다. 새 함수가 빠지면 여기서 걸린다.
select pg_temp.expect_text('신청 행을 돌려주는 브라우저 함수는 모두 메모를 비운다',
  (select string_agg(p.proname, ',' order by p.proname) from pg_proc p
    where p.prorettype = 'public.refund_requests'::regtype
      and has_function_privilege('authenticated', p.oid, 'execute')
      -- fn_request_refund 는 방금 넣은(메모 없는) 행만, fn_complete_cash_refund 는 fn_complete_refund 의 반환만 돌려준다.
      and p.proname not in ('fn_request_refund', 'fn_complete_cash_refund')
      and p.prosrc not like '%admin_memo := null%'), null);

-- ---------------------------------------------------------------------
-- 서버(service_role)
-- ---------------------------------------------------------------------
-- 서버 요청의 JWT 역할은 service_role 이다.
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select set_config('request.jwt.claim.sub', '', true);
set local role service_role;
select pg_temp.expect_text('service_role: 메모를 2000자까지 쓴다',
  pg_temp.state_of(format('update public.refund_requests set admin_memo = repeat(%L, 2000) where id = %s', '가', (select id from ids where k = 'pending'))), 'ok');
select pg_temp.expect_text('service_role: 2001자는 CHECK 가 거부한다',
  pg_temp.state_of(format('update public.refund_requests set admin_memo = repeat(%L, 2001) where id = %s', '가', (select id from ids where k = 'pending'))), '23514');
select pg_temp.expect_text('service_role: 저장한 메모를 읽는다',
  (select length(r.admin_memo)::text from public.refund_requests r where r.id = (select id from ids where k = 'pending')), '2000');
select pg_temp.expect_text('환불 신청 목록 뷰: 수강자명',
  (select v.student_name from public.admin_refund_request_entries v where v.id = (select id from ids where k = 'pending')), 'rm-student@t.local');
-- 환불 처리 대장과 같은 항목(REV-02#1.19): 소속, 납부금액, 처리자.
select pg_temp.expect_text('환불 신청 목록 뷰: 납부금액',
  (select v.paid_amount::text from public.admin_refund_request_entries v where v.id = (select id from ids where k = 'pending')), '40000');
select pg_temp.expect_text('환불 신청 목록 뷰: 처리 전에는 처리자가 비어 있거나 시스템이다',
  (select coalesce(v.processed_by_name, '-') from public.admin_refund_request_entries v where v.id = (select id from ids where k = 'pending')), '-');
select pg_temp.expect_text('환불 신청 목록 뷰: 처리한 관리자 이름',
  (select v.processed_by_name from public.admin_refund_request_entries v where v.id = (select id from ids where k = 'complete')), 'rm-admin@t.local');
select pg_temp.expect_text('환불 신청 목록 뷰: 소속 칸',
  pg_temp.state_of('select tenant_name from public.admin_refund_request_entries'), 'ok');
reset role;

rollback;
