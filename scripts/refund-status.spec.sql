-- =====================================================================
-- 환불 상태 SQL 스펙: fn_order_status_words, fn_my_order_status,
-- fn_manual_refund_fail_after_lookup, fn_manual_refund_resume (REV-01#12, REV-01#17, 소유자 결정 2026-12-09)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/refund-status.spec.sql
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

-- auth.uid() 시뮬레이션: request.jwt.claims 를 트랜잭션 로컬로 세팅한다.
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

-- 사람: 학부모 P, 학생 S, 낯선 사람 X, 환불 처리 권한이 있는 관리자 A.
select pg_temp.mk_user('00000000-0000-0000-0000-00000000f001', 'rs-parent@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000f002', 'rs-student@t.local', 'student');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000f003', 'rs-stranger@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000f004', 'rs-admin@t.local', 'teacher');

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f002', 'approved', now());

insert into public.admin_resources (key, group_title, label)
values ('refundRequests', 'rs-spec', '환불 처리')
on conflict (key) do nothing;
insert into public.admin_members (profile_id, status)
values ('00000000-0000-0000-0000-00000000f004', 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
values ('00000000-0000-0000-0000-00000000f004', 'refundRequests', 'edit');

-- 주문 한 건(항목 없음). 학생 결제(p_student_pays)는 학부모가 동의만 하고 학생이 결제한 주문이다.
create function pg_temp.mk_order(p_id text, p_status text, p_amount integer,
  p_raw jsonb default null, p_student_pays boolean default false) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    paid_at, raw, student_profile_id, parent_profile_id,
    approval_status, requested_at, responded_at,
    approval_method, consented_by, consented_at
  ) values (
    p_id,
    case when p_student_pays then '00000000-0000-0000-0000-00000000f002'::uuid
         else '00000000-0000-0000-0000-00000000f001'::uuid end,
    p_status, p_id, p_amount, 0, p_amount, 'rs-spec@test.local',
    case when p_status in ('paid', 'refunded') then now() end,
    p_raw,
    '00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000f001',
    'approved', now(), now(),
    case when p_student_pays then 'consent_only' else 'parent_pays' end,
    case when p_student_pays then '00000000-0000-0000-0000-00000000f001'::uuid end,
    case when p_student_pays then now() end
  );
end $$;

-- 온라인 환불 신청 한 건(학부모 승인 끝남).
create function pg_temp.mk_req(p_order_id text, p_amount integer, p_status text) returns void
language plpgsql as $$
begin
  insert into public.refund_requests (
    user_id, order_id, amount, status,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, completed_at, cash_pending_at
  ) values (
    '00000000-0000-0000-0000-00000000f001', p_order_id, p_amount, p_status,
    '00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000f001',
    '00000000-0000-0000-0000-00000000f001',
    'approved', now(),
    case when p_status = 'completed' then now() end,
    case when p_status = 'cash_pending' then now() end
  );
end $$;

-- 수동처리 환불 한 줄.
create function pg_temp.mk_man(p_order_id text, p_amount integer, p_status text,
  p_window_key text, p_reply jsonb default null) returns void
language plpgsql as $$
begin
  insert into public.manual_refunds (
    order_id, payer_user_id, amount, reason, request_date, refund_kind, refund_method,
    status, window_key, request_fingerprint, cash_pending_at, completed_at, last_toss_reply
  ) values (
    p_order_id, '00000000-0000-0000-0000-00000000f001', p_amount, 'rs-spec',
    (select public.fn_local_date(now(), p.time_zone) from public.orders o join public.profiles p on p.id = o.user_id where o.id = p_order_id),
    'general', '카드취소', p_status, p_window_key, 'fp-' || p_window_key,
    case when p_status = 'cash_pending' then now() end,
    case when p_status = 'completed' then now() end,
    p_reply
  );
end $$;

create function pg_temp.words(p_order_id text) returns text
language sql as $$
  select s.status_word || case when s.partial then '/일부' else '' end
    from public.fn_order_status_words(p_order_id) s
$$;

-- ---------------------------------------------------------------------
-- fn_order_status_words
-- ---------------------------------------------------------------------
-- 결제 뒤 주문: 처리완료 신청 30000 + 처리완료 수동처리 20000 이 일부 환불이다. 현금처리중 신청은 세지 않는다.
select pg_temp.mk_order('rs-partial', 'paid', 100000);
select pg_temp.mk_req('rs-partial', 30000, 'completed');
select pg_temp.mk_man('rs-partial', 20000, 'completed', 'rs-w-partial');
select pg_temp.expect_text('fn_order_status_words: 일부 환불(처리완료 신청과 수동처리의 합)',
  pg_temp.words('rs-partial'), '결제완료/일부');
select pg_temp.mk_order('rs-partial-cash', 'paid', 100000);
select pg_temp.mk_req('rs-partial-cash', 30000, 'completed');
select pg_temp.mk_req('rs-partial-cash', 5000, 'cash_pending');
select pg_temp.expect_text('fn_order_status_words: 일부 환불한 주문도 현금처리중 신청이 있으면 환불대기',
  pg_temp.words('rs-partial-cash'), '환불대기');
select pg_temp.expect_text('fn_order_completed_refund_amount: 처리완료 신청과 처리완료 수동처리만 더한다',
  public.fn_order_completed_refund_amount('rs-partial')::text, '50000');

select pg_temp.mk_order('rs-cash-paid', 'paid', 100000);
select pg_temp.mk_req('rs-cash-paid', 100000, 'cash_pending');
select pg_temp.expect_text('fn_order_status_words: 결제 뒤 주문의 현금처리중 온라인 신청은 열린 신청이라 환불대기',
  pg_temp.words('rs-cash-paid'), '환불대기');

select pg_temp.mk_order('rs-cash-canceled', 'canceled', 100000);
select pg_temp.mk_req('rs-cash-canceled', 100000, 'cash_pending');
select pg_temp.expect_text('fn_order_status_words: 결제취소 주문의 현금처리중 늦은 입금 환불은 환불대기',
  pg_temp.words('rs-cash-canceled'), '환불대기');

select pg_temp.mk_order('rs-va-past', 'waiting_deposit', 100000,
  jsonb_build_object('virtualAccount', jsonb_build_object('dueDate', (now() - interval '2 days')::text)));
select pg_temp.expect_text('fn_order_status_words: 입금기한만료(입금기한이 지난 가상계좌)',
  pg_temp.words('rs-va-past'), '입금기한만료');

select pg_temp.mk_order('rs-va-open', 'waiting_deposit', 100000,
  jsonb_build_object('virtualAccount', jsonb_build_object('dueDate', (now() + interval '2 days')::text)));
select pg_temp.expect_text('fn_order_status_words: 결제대기(입금기한이 남은 가상계좌)',
  pg_temp.words('rs-va-open'), '결제대기');

select pg_temp.mk_order('rs-raw-expired', 'canceled', 100000, '{"status": "EXPIRED"}'::jsonb);
select pg_temp.expect_text('fn_order_status_words: 입금기한만료(결제사 원본 EXPIRED)',
  pg_temp.words('rs-raw-expired'), '입금기한만료');

select pg_temp.mk_order('rs-refunded', 'refunded', 100000);
select pg_temp.expect_text('fn_order_status_words: 환불완료(환불됨 주문)',
  pg_temp.words('rs-refunded'), '환불완료');

select pg_temp.mk_order('rs-canceled-done', 'canceled', 100000);
select pg_temp.mk_man('rs-canceled-done', 100000, 'completed', 'rs-w-canceled-done');
select pg_temp.expect_text('fn_order_status_words: 환불완료(결제취소 주문의 처리완료 환불)',
  pg_temp.words('rs-canceled-done'), '환불완료');

select pg_temp.mk_order('rs-canceled', 'canceled', 100000);
select pg_temp.expect_text('fn_order_status_words: 결제취소(환불 없음)',
  pg_temp.words('rs-canceled'), '결제취소');

select pg_temp.mk_order('rs-canceled-failed', 'canceled', 100000);
select pg_temp.mk_man('rs-canceled-failed', 100000, 'failed', 'rs-w-canceled-failed');
select pg_temp.expect_text('fn_order_status_words: 결제취소(실패한 수동처리만 있음)',
  pg_temp.words('rs-canceled-failed'), '결제취소');

-- ---------------------------------------------------------------------
-- fn_my_order_status: 결제자, 학생, 학부모만 본다
-- ---------------------------------------------------------------------
select pg_temp.mk_order('rs-student-pay', 'paid', 40000, null, true);

create function pg_temp.mine(p_ids text[]) returns text
language sql as $$
  select coalesce(string_agg(s.order_id || '=' || s.status_word || '=' || s.refunded_amount, ',' order by s.order_id), 'none')
    from public.fn_my_order_status(p_ids) s
$$;

grant execute on function pg_temp.expect_text(text, text, text) to authenticated;
grant execute on function pg_temp.state_of(text) to authenticated;
grant execute on function pg_temp.mine(text[]) to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f001');
set local role authenticated;
select pg_temp.expect_text('fn_my_order_status: 학부모 결제 주문을 학부모가 본다',
  pg_temp.mine(array['rs-partial']), 'rs-partial=일부 환불=50000');
select pg_temp.expect_text('fn_my_order_status: 학생 결제 주문을 연결된 학부모가 본다',
  pg_temp.mine(array['rs-student-pay']), 'rs-student-pay=결제 완료=0');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f002');
set local role authenticated;
select pg_temp.expect_text('fn_my_order_status: 학부모 결제 주문을 학생이 본다',
  pg_temp.mine(array['rs-partial']), 'rs-partial=일부 환불=50000');
select pg_temp.expect_text('fn_my_order_status: 학생 결제 주문을 결제자(학생)가 본다',
  pg_temp.mine(array['rs-student-pay']), 'rs-student-pay=결제 완료=0');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f003');
set local role authenticated;
select pg_temp.expect_text('fn_my_order_status: 낯선 사람은 아무것도 못 본다',
  pg_temp.mine(array['rs-partial', 'rs-student-pay']), 'none');
reset role;

-- ---------------------------------------------------------------------
-- fn_manual_refund_fail_after_lookup: 보낸 적이 없거나 확정된 4xx 일 때만 실패로 닫는다
-- ---------------------------------------------------------------------
select pg_temp.mk_order('rs-mr', 'paid', 1000000);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-never', null);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-sent',
  '{"status": null, "sent_at": "2026-12-09T00:00:00Z"}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-500',
  '{"status": 500, "code": "FAILED_INTERNAL_SYSTEM_PROCESSING"}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-408', '{"status": 408}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-429', '{"status": 429}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-code-1',
  '{"status": 409, "code": "IDEMPOTENT_REQUEST_PROCESSING"}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-code-2',
  '{"status": 409, "code": "ALREADY_PROCESSING_REQUEST"}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-code-3',
  '{"status": 400, "code": "ALREADY_REFUNDING_PAYMENT"}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-code-4',
  '{"status": 400, "code": "PROVIDER_ERROR"}'::jsonb);
select pg_temp.mk_man('rs-mr', 1000, 'processing', 'rs-w-4xx',
  '{"status": 400, "code": "INVALID_REFUND_AMOUNT"}'::jsonb);

create function pg_temp.close_state(p_key text) returns text
language plpgsql as $$
begin
  perform public.fn_manual_refund_fail_after_lookup(p_key);
  return 'ok';
exception when others then
  return sqlstate;
end $$;

create function pg_temp.mr_status(p_key text) returns text
language sql as $$ select m.status from public.manual_refunds m where m.window_key = p_key $$;

grant execute on function pg_temp.close_state(text) to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 보낸 적이 없으면 실패로 닫는다',
  pg_temp.close_state('rs-w-never'), 'ok');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 보냄 표시만 있으면 WC158',
  pg_temp.close_state('rs-w-sent'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 5xx 는 WC158',
  pg_temp.close_state('rs-w-500'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 408 은 WC158',
  pg_temp.close_state('rs-w-408'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 429 는 WC158',
  pg_temp.close_state('rs-w-429'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 처리 중 코드는 WC158(IDEMPOTENT_REQUEST_PROCESSING)',
  pg_temp.close_state('rs-w-code-1'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 처리 중 코드는 WC158(ALREADY_PROCESSING_REQUEST)',
  pg_temp.close_state('rs-w-code-2'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 처리 중 코드는 WC158(ALREADY_REFUNDING_PAYMENT)',
  pg_temp.close_state('rs-w-code-3'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 처리 중 코드는 WC158(PROVIDER_ERROR)',
  pg_temp.close_state('rs-w-code-4'), 'WC158');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 확정된 4xx 는 실패로 닫는다',
  pg_temp.close_state('rs-w-4xx'), 'ok');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 이미 실패로 닫힌 줄은 그대로 돌려준다',
  pg_temp.close_state('rs-w-4xx'), 'ok');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 없는 창 키는 WC153',
  pg_temp.close_state('rs-w-none'), 'WC153');
reset role;

select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 닫힌 줄의 상태(보낸 적 없음, 확정된 4xx)',
  pg_temp.mr_status('rs-w-never') || '/' || pg_temp.mr_status('rs-w-4xx'), 'failed/failed');
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 막힌 줄은 처리 중으로 남는다',
  (select string_agg(m.status, ',' order by m.window_key) from public.manual_refunds m
    where m.window_key in ('rs-w-sent', 'rs-w-500', 'rs-w-408', 'rs-w-429',
                           'rs-w-code-1', 'rs-w-code-2', 'rs-w-code-3', 'rs-w-code-4')),
  'processing,processing,processing,processing,processing,processing,processing,processing');

select pg_temp.as_user('00000000-0000-0000-0000-00000000f003');
set local role authenticated;
select pg_temp.expect_text('fn_manual_refund_fail_after_lookup: 환불 처리 권한이 없으면 42501',
  pg_temp.close_state('rs-w-sent'), '42501');
reset role;

-- ---------------------------------------------------------------------
-- fn_manual_refund_resume: 저장된 처리 중 줄을 읽기만 한다
-- ---------------------------------------------------------------------
select pg_temp.mk_man('rs-mr', 2000, 'processing', 'rs-w-resume', '{"status": 500}'::jsonb);
create temp table snap as select m.window_key, to_jsonb(m) as j from public.manual_refunds m;

create function pg_temp.resume_text(p_key text) returns text
language sql as $$
  select r.window_key || '/' || r.status || '/' || r.amount from public.fn_manual_refund_resume(p_key) r
$$;
grant execute on function pg_temp.resume_text(text) to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('fn_manual_refund_resume: 저장된 처리 중 줄을 돌려준다',
  pg_temp.resume_text('rs-w-resume'), 'rs-w-resume/processing/2000');
select pg_temp.expect_text('fn_manual_refund_resume: 실패로 닫힌 줄은 WC154',
  pg_temp.state_of($q$select public.fn_manual_refund_resume('rs-w-4xx')$q$), 'WC154');
select pg_temp.expect_text('fn_manual_refund_resume: 없는 창 키는 WC153',
  pg_temp.state_of($q$select public.fn_manual_refund_resume('rs-w-none')$q$), 'WC153');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f003');
set local role authenticated;
select pg_temp.expect_text('fn_manual_refund_resume: 환불 처리 권한이 없으면 42501',
  pg_temp.state_of($q$select public.fn_manual_refund_resume('rs-w-resume')$q$), '42501');
reset role;

select pg_temp.expect_text('fn_manual_refund_resume: 줄을 바꾸지 않는다',
  (select count(*) from snap s join public.manual_refunds m on m.window_key = s.window_key
    where to_jsonb(m) is distinct from s.j and m.window_key = 'rs-w-resume')::text, '0');
select pg_temp.expect_text('fn_manual_refund_resume: 읽기 전용 함수(stable)',
  (select p.provolatile::text from pg_proc p
    where p.oid = 'public.fn_manual_refund_resume(text)'::regprocedure), 's');

-- ---------------------------------------------------------------------
-- 자동 취소 실패 시스템 신청(REV-02#1)
-- ---------------------------------------------------------------------
-- 닫힌(반려) 주문에 늦게 온 결제의 시스템 신청을 열고 신청 id 를 돌려준다.
create function pg_temp.mk_system(p_order_id text, p_kind text, p_student_pays boolean) returns bigint
language plpgsql as $$
declare v_id bigint;
begin
  perform pg_temp.mk_order(p_order_id, 'canceled', 40000, null, p_student_pays);
  update public.orders set approval_status = 'rejected', reject_reason = '거절' where id = p_order_id;
  select r.id into v_id from public.fn_open_auto_cancel_refund(
    p_order_id, p_kind, now(), '가상계좌', 'pk-' || p_order_id, '{}'::jsonb) r;
  return v_id;
end $$;

create temp table sys (k text, id bigint);
grant select on sys to authenticated;
insert into sys values
  ('card', pg_temp.mk_system('rs-sys-card', 'card_cancel_failed', false)),
  ('va', pg_temp.mk_system('rs-sys-va', 'virtual_account_deposit', false));

select pg_temp.expect_text('자동 취소 실패 신청: 카드 취소 실패의 신청사유(REV-02#1)',
  (select r.reason from public.refund_requests r where r.id = (select id from sys where k = 'card')), '자동 취소 실패');
select pg_temp.expect_text('자동 취소 실패 신청: 가상계좌 입금의 신청사유(REV-02#1)',
  (select r.reason from public.refund_requests r where r.id = (select id from sys where k = 'va')), '자동 취소 실패');
select pg_temp.expect_text('자동 취소 실패 신청: 승인 상태, 결제 전액',
  (select r.status || '/' || r.approval_status || '/' || r.amount from public.refund_requests r
    where r.id = (select id from sys where k = 'card')), 'approved/approved/40000');

-- 학생 결제 가상계좌 주문의 시스템 신청에 학부모 명의 계좌가 적힌 건(REV-02#1, REV-01-2#8).
insert into sys values ('named', pg_temp.mk_system('rs-sys-named', 'virtual_account_deposit', true));
update public.refund_requests
   set refund_bank = '88', refund_account = '110123456789', refund_holder = '김학부모', account_parent_named = true
 where id = (select id from sys where k = 'named');

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('학부모 명의 시스템 신청: 카드 완료는 WC156',
  pg_temp.state_of(format('select public.fn_complete_refund(%s)', (select id from sys where k = 'named'))), 'WC156');
select pg_temp.expect_text('학부모 명의 시스템 신청: 토스 거절 없이 현금 환급 등록',
  pg_temp.state_of(format('select public.fn_start_cash_refund(%s, ''88'', ''110123456789'', ''결제자'')', (select id from sys where k = 'named'))), 'ok');
select pg_temp.expect_text('학부모 명의 시스템 신청: 증빙으로 현금 환급 완료',
  pg_temp.state_of(format('select public.fn_complete_cash_refund(%s, %L)', (select id from sys where k = 'named'), '이체 확인')), 'ok');
select pg_temp.expect_text('결제자 명의 시스템 신청: 토스 거절 전 현금 환급은 WC132',
  pg_temp.state_of(format('select public.fn_start_cash_refund(%s, ''88'', ''110123456789'', ''결제자'')', (select id from sys where k = 'va'))), 'WC132');
reset role;

select pg_temp.expect_text('학부모 명의 표시는 현금 환급 등록 뒤에도 남는다',
  (select r.account_parent_named::text from public.refund_requests r where r.id = (select id from sys where k = 'named')), 'true');

-- 계좌 확인 통화가 안 되면 승인 상태의 학부모 명의 신청을 송금 전에 반려한다(REV-02#1, REV-02#6).
insert into sys values ('named-reject', pg_temp.mk_system('rs-sys-named-reject', 'virtual_account_deposit', true));
update public.refund_requests
   set refund_bank = '88', refund_account = '110123456789', refund_holder = '김학부모', account_parent_named = true
 where id = (select id from sys where k = 'named-reject');

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('학부모 명의가 아닌 승인 신청은 반려하지 못한다(WC036)',
  pg_temp.state_of(format('select public.fn_admin_transition_refund(%s, %L)', (select id from sys where k = 'card'), 'reject')), 'WC036');
select pg_temp.expect_text('학부모 명의 승인 신청은 송금 전에 반려한다',
  pg_temp.state_of(format('select public.fn_admin_transition_refund(%s, %L, %L)', (select id from sys where k = 'named-reject'), 'reject', '계좌 확인 안 됨')), 'ok');
select pg_temp.expect_text('학부모 명의 승인 신청 반려: 상태와 사유',
  (select r.status || '/' || r.reject_reason from public.refund_requests r where r.id = (select id from sys where k = 'named-reject')), 'rejected/계좌 확인 안 됨');
select pg_temp.expect_text('반려한 신청은 현금 환급하지 못한다(WC036)',
  pg_temp.state_of(format('select public.fn_start_cash_refund(%s, ''88'', ''110123456789'', ''결제자'')', (select id from sys where k = 'named-reject'))), 'WC036');
select pg_temp.expect_text('현금 환급을 끝낸 학부모 명의 신청은 반려하지 못한다(WC036)',
  pg_temp.state_of(format('select public.fn_admin_transition_refund(%s, %L)', (select id from sys where k = 'named'), 'reject')), 'WC036');
reset role;

-- ---------------------------------------------------------------------
-- 반려한 자동 취소 실패 신청은 결제한 사람이나 그 주문의 학부모가 다시 신청한다(REV-02#1 "다시 신청해 달라")
-- ---------------------------------------------------------------------
create temp table reapply as
  select r.id as old_id, r.user_id as payer, o.paid_at
    from public.refund_requests r join public.orders o on o.id = r.order_id
   where r.id = (select id from sys where k = 'named-reject');
grant select on reapply to authenticated;

create function pg_temp.reapply_state(p_id bigint) returns text
language sql as $$
  select pg_temp.state_of(format('select public.fn_reapply_system_refund(%s)', p_id));
$$;
grant execute on function pg_temp.reapply_state(bigint) to authenticated;

-- 관리자 계정은 다시 신청하는 사람이 아니다.
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('다시 신청: 결제한 사람이 아니면 WC027', pg_temp.reapply_state((select old_id from reapply)), 'WC027');
reset role;

select pg_temp.as_user((select payer from reapply));
set local role authenticated;
select pg_temp.expect_text('다시 신청: 반려하지 않은 신청은 WC168',
  pg_temp.reapply_state((select id from sys where k = 'named')), 'WC168');
create temp table reapplied as select public.fn_reapply_system_refund((select old_id from reapply)) as id;
select pg_temp.expect_text('다시 신청: 같은 신청에서 다시 눌러도 새 신청은 하나다',
  public.fn_reapply_system_refund((select old_id from reapply))::text, (select id::text from reapplied));
reset role;

select pg_temp.expect_text('다시 신청: 승인 상태의 계좌 없는 시스템 신청이 결제 전액으로 생긴다',
  (select r.status || '/' || r.approval_status || '/' || r.created_by_system::text || '/' || r.amount || '/' || r.reason
          || '/' || (r.refund_account is null)::text || '/' || r.account_parent_named::text
     from public.refund_requests r where r.id = (select id from reapplied)),
  'approved/approved/true/40000/자동 취소 실패/true/false');
select pg_temp.expect_text('다시 신청: 반려한 신청은 그대로 남는다',
  (select r.status from public.refund_requests r where r.id = (select old_id from reapply)), 'rejected');
-- 환급 기한과 지연배상금의 기산점은 주문의 결제일이다. 반려와 다시 신청이 옮기지 않는다.
select pg_temp.expect_text('다시 신청: 주문의 결제일은 그대로다',
  (select o.paid_at::text from public.orders o join public.refund_requests r on r.order_id = o.id where r.id = (select id from reapplied)),
  (select paid_at::text from reapply));

-- ---------------------------------------------------------------------
-- fn_manual_refund_reserve 의 거절 코드(REV-01-2#9): 결제 전, 취소, 열린 신청, 처리 중인 수동처리를 나눈다
-- ---------------------------------------------------------------------
create function pg_temp.reserve_state(p_order_id text) returns text
language sql as $$
  select pg_temp.state_of(format(
    'select public.fn_manual_refund_reserve(%L, %L, 1000, %L, (select public.fn_local_date(now(), p.time_zone) from public.orders o join public.profiles p on p.id = o.user_id where o.id = %L), %L, %L, %L, false, null, null, null, %L)',
    p_order_id, 'rs-rv-' || p_order_id, '사유', p_order_id, 'general', '계좌이체', '{}', 'fp'));
$$;
grant execute on function pg_temp.reserve_state(text) to authenticated;

select pg_temp.mk_order('rs-rv-pending', 'pending', 10000);
select pg_temp.mk_order('rs-rv-deposit', 'waiting_deposit', 10000);
select pg_temp.mk_order('rs-rv-failed', 'failed', 10000);
select pg_temp.mk_order('rs-rv-canceled', 'canceled', 10000);
update public.orders set paid_at = now() where id = 'rs-rv-canceled';
select pg_temp.mk_order('rs-rv-open', 'paid', 10000);
select pg_temp.mk_req('rs-rv-open', 1000, 'requested');
select pg_temp.mk_order('rs-rv-busy', 'paid', 10000);
select pg_temp.mk_man('rs-rv-busy', 1000, 'processing', 'rs-w-busy');
select pg_temp.mk_order('rs-rv-cash', 'paid', 10000);
update public.orders set payment_key = 'pk-rs-rv-cash' where id = 'rs-rv-cash';

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('fn_manual_refund_reserve: 결제대기 주문은 WC164', pg_temp.reserve_state('rs-rv-pending'), 'WC164');
select pg_temp.expect_text('fn_manual_refund_reserve: 입금 대기 주문은 WC164', pg_temp.reserve_state('rs-rv-deposit'), 'WC164');
select pg_temp.expect_text('fn_manual_refund_reserve: 결제 실패 주문은 WC164', pg_temp.reserve_state('rs-rv-failed'), 'WC164');
select pg_temp.expect_text('fn_manual_refund_reserve: 결제 뒤 취소한 주문은 WC142', pg_temp.reserve_state('rs-rv-canceled'), 'WC142');
select pg_temp.expect_text('fn_manual_refund_reserve: 열린 신청이 있으면 WC143', pg_temp.reserve_state('rs-rv-open'), 'WC143');
select pg_temp.expect_text('fn_manual_refund_reserve: 처리 중인 수동처리가 있으면 WC163', pg_temp.reserve_state('rs-rv-busy'), 'WC163');
select pg_temp.expect_text('fn_manual_refund_reserve: 받는 계좌가 없는 현금 환급은 WC058(REV-01-2#7)', pg_temp.reserve_state('rs-rv-cash'), 'WC058');
create function pg_temp.reserve_cash() returns text
language sql as $$
  select pg_temp.state_of(format(
    'select public.fn_manual_refund_reserve(%L, %L, 1000, %L, (select public.fn_local_date(now(), p.time_zone) from public.orders o join public.profiles p on p.id = o.user_id where o.id = %L), %L, %L, %L, false, %L, %L, %L, %L)',
    'rs-rv-cash', 'rs-rv-cash-ok', '사유', 'rs-rv-cash', 'general', '계좌이체', '{}', '88', '110123456789', '결제자', 'fp'));
$$;
grant execute on function pg_temp.reserve_cash() to authenticated;
select pg_temp.expect_text('fn_manual_refund_reserve: 결제사가 취소할 수 있는 결제의 현금 환급은 WC132(REV-01-2#7)', pg_temp.reserve_cash(), 'WC132');
reset role;

-- 결제사가 취소할 수 없다고 답해 실패로 닫힌 수동처리가 있으면 현금 환급할 수 있다.
select pg_temp.mk_man('rs-rv-cash', 1000, 'failed', 'rs-w-refused');
update public.manual_refunds set last_toss_reply = '{"status": 403, "code": "NOT_CANCELABLE_PAYMENT"}' where window_key = 'rs-w-refused';
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('fn_manual_refund_reserve: 계좌를 넣은 현금 환급은 예약한다', pg_temp.reserve_cash(), 'ok');
reset role;

-- 토스가 거절한 계좌의 재입력(REV-02-1#2): 거절이 남은 신청만 결제한 사람, 그 주문의 학부모, 환불 처리 권한 관리자가 다시 넣는다.
create function pg_temp.set_account(p_order_id text, p_account text) returns text
language sql as $$
  select pg_temp.state_of(format('select public.fn_set_system_refund_account(%s, %L, %L, %L)',
    (select id from public.refund_requests where order_id = p_order_id), '신한', p_account, '결제자'));
$$;
grant execute on function pg_temp.set_account(text, text) to authenticated;

select pg_temp.mk_order('rs-ra', 'paid', 10000, '{"virtualAccount": {"bank": "신한"}}');
select pg_temp.mk_req('rs-ra', 1000, 'approved');
update public.refund_requests
   set user_id = '00000000-0000-0000-0000-00000000f002', requested_by = '00000000-0000-0000-0000-00000000f002', refund_bank = '국민', refund_account = '111', refund_holder = '옛 예금주'
 where order_id = 'rs-ra';

select pg_temp.as_user('00000000-0000-0000-0000-00000000f001');
set local role authenticated;
select pg_temp.expect_text('거절이 없는 고객 신청은 WC134', pg_temp.set_account('rs-ra', '222'), 'WC134');
reset role;

update public.refund_requests set refund_account_rejected_at = now(), refund_account_rejections = 1 where order_id = 'rs-ra';

select pg_temp.as_user('00000000-0000-0000-0000-00000000f002');
set local role authenticated;
select pg_temp.expect_text('결제자가 아닌 신청 학생은 WC027', pg_temp.set_account('rs-ra', '222'), 'WC027');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f001');
set local role authenticated;
select pg_temp.expect_text('결제한 학부모가 다시 넣는다', pg_temp.set_account('rs-ra', '222-333'), 'ok');
reset role;
select pg_temp.expect_text('새 계좌가 앞 계좌를 대신한다',
  (select refund_account || '/' || refund_holder || '/' || (refund_account_rejected_at is null)::text || '/' || refund_account_rejections::text
     from public.refund_requests where order_id = 'rs-ra'),
  '222333/결제자/true/1');

update public.refund_requests set refund_account_rejected_at = now(), status = 'processing' where order_id = 'rs-ra';
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('환불 처리 권한 관리자가 직접 받은 계좌를 넣는다', pg_temp.set_account('rs-ra', '444'), 'ok');
reset role;

-- 환불 신청의 금액 조정(REV-01-2#5): 처리 권한 관리자만, 기준액과 다르면 사유와 함께, 최대 환불 금액 안에서 고친다.
create function pg_temp.set_amount(p_order_id text, p_amount integer, p_reason text default null, p_card boolean default false, p_cap integer default null) returns text
language sql as $$
  select pg_temp.state_of(format('select public.fn_set_refund_amount(%s, %s, %L, %L, %L)',
    (select max(id) from public.refund_requests where order_id = p_order_id and status <> 'completed'), p_amount, p_reason, p_card, p_cap));
$$;
grant execute on function pg_temp.set_amount(text, integer, text, boolean, integer) to authenticated;

-- 이 칸들은 호출자 토큰으로 읽는 곳이 없어 authenticated 에 SELECT 권한이 없다. 저장된 값을 확인하는 도우미라 만든 역할의 권한으로 읽는다.
create function pg_temp.amounts(p_order_id text) returns text
language sql security definer as $$
  select concat_ws('/', amount, coalesce(quoted_amount::text, '-'), coalesce(adjust_reason, '-'), coalesce(card_sent_amount::text, '-'))
    from public.refund_requests where order_id = p_order_id and status <> 'completed'
$$;
grant execute on function pg_temp.amounts(text) to authenticated;

select pg_temp.mk_order('rs-adj', 'paid', 10000);
select pg_temp.mk_req('rs-adj', 3000, 'completed');
select pg_temp.mk_req('rs-adj', 6000, 'approved');

select pg_temp.as_user('00000000-0000-0000-0000-00000000f001');
set local role authenticated;
select pg_temp.expect_text('권한 없는 회원은 금액을 못 고친다', pg_temp.set_amount('rs-adj', 5000, '사유'), '42501');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('기준액과 다른데 사유가 없으면 WC165', pg_temp.set_amount('rs-adj', 5000, '  '), 'WC165');
select pg_temp.expect_text('낸 금액에서 이미 환불한 금액을 뺀 값을 넘으면 WC144', pg_temp.set_amount('rs-adj', 7001, '사유'), 'WC144');
select pg_temp.expect_text('사유와 함께 고친다', pg_temp.set_amount('rs-adj', 7000, '위약금 면제'), 'ok');
select pg_temp.expect_text('처음 신청 금액과 조정 사유를 남긴다', pg_temp.amounts('rs-adj'), '7000/6000/위약금 면제/-');
select pg_temp.expect_text('기준액으로 되돌리면 사유가 필요 없다', pg_temp.set_amount('rs-adj', 6000), 'ok');
select pg_temp.expect_text('기준액이면 조정 사유를 지운다', pg_temp.amounts('rs-adj'), '6000/6000/-/-');
select pg_temp.expect_text('카드 환불로 보내는 금액을 적는다', pg_temp.set_amount('rs-adj', 5000, '일부 이용', true), 'ok');
select pg_temp.expect_text('보낸 금액', pg_temp.amounts('rs-adj'), '5000/6000/일부 이용/5000');
select pg_temp.expect_text('결제사에 보낸 뒤 다른 금액은 WC166', pg_temp.set_amount('rs-adj', 6000, null, true), 'WC166');
select pg_temp.expect_text('같은 금액은 다시 누를 수 있다', pg_temp.set_amount('rs-adj', 5000, '일부 이용', true), 'ok');
reset role;

-- 최대 환불 금액이나 결제사에서 취소할 수 있는 금액까지 줄인 값은 관리자가 넣은 조정이 아니라 사유가 필요 없다(REV-01-2#4).
select pg_temp.mk_order('rs-cap', 'paid', 10000);
select pg_temp.mk_req('rs-cap', 3000, 'completed');
select pg_temp.mk_req('rs-cap', 9000, 'approved');
select pg_temp.mk_order('rs-bal', 'paid', 10000);
select pg_temp.mk_req('rs-bal', 6000, 'approved');
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('최대 환불 금액보다 더 줄이면 사유가 있어야 한다', pg_temp.set_amount('rs-cap', 6999), 'WC165');
select pg_temp.expect_text('최대 환불 금액까지 줄이는 것은 사유가 없다', pg_temp.set_amount('rs-cap', 7000), 'ok');
select pg_temp.expect_text('기준 환불액은 그대로 남는다', pg_temp.amounts('rs-cap'), '7000/9000/-/-');
select pg_temp.expect_text('결제사 상한 없이 줄이면 WC165', pg_temp.set_amount('rs-bal', 4000, null, true), 'WC165');
select pg_temp.expect_text('결제사 상한까지 줄이는 것은 사유가 없다', pg_temp.set_amount('rs-bal', 4000, null, true, 4000), 'ok');
select pg_temp.expect_text('보낸 금액을 다시 보내면 상한 없이도 받는다', pg_temp.set_amount('rs-bal', 4000, null, true), 'ok');
select pg_temp.expect_text('결제사 상한 처리의 금액', pg_temp.amounts('rs-bal'), '4000/6000/-/4000');
reset role;

-- 재견적(WC039): 사유를 적고 고친 금액은 지금 견적보다 커도 처리한다.
select pg_temp.mk_order('rs-q', 'paid', 10000);
update public.orders set payment_key = 'pk-rs-q' where id = 'rs-q';
-- 오래전에 끝난 이용권이라 지금 견적은 0원이다.
insert into public.programs (program_key, name) values ('rs-prog', 'rs-spec');
insert into public.products (service_key, service_name, name, slug, program_key, list_price, price, duration_months)
values ('rs', 'rs-spec', 'rs-item', 'rs-item', 'rs-prog', 10000, 10000, 1);
insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
select 'rs-q', p.slug, p.service_key, p.name, 10000, 10000, 1, p.id from public.products p where p.slug = 'rs-item';
select public.fn_grant_program_access_for_order('rs-q', '00000000-0000-0000-0000-00000000f001', '2020-01-01 00:00:00+00');
select pg_temp.mk_req('rs-q', 6000, 'approved');
-- 브라우저의 직접 UPDATE 는 권한부터 없다(20261211060735_refund_request_memo.sql).
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('환불 처리 권한 관리자도 환불 신청을 직접 고칠 권한이 없다',
  pg_temp.state_of('update public.refund_requests set refund_account_rejections = 1 where order_id = ''rs-q'''), '42501');
reset role;
-- 아래 WC136 단언은 두 번째 방어선인 트리거를 본다. 권한과 정책을 이 트랜잭션에서 그 단언들이 끝날 때까지만 연다.
grant update on table public.refund_requests to authenticated;
create policy rs_spec_update on public.refund_requests for update to authenticated using (true) with check (true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('현금 환급은 받는 계좌를 꼭 받는다(REV-01-2#7, WC058)',
  pg_temp.state_of('select public.fn_start_cash_refund((select id from public.refund_requests where order_id = ''rs-q''), ''88'', '' - '', ''결제자'')'), 'WC058');
select pg_temp.expect_text('결제사가 취소할 수 있는 결제는 고객 신청도 현금 환급하지 못한다(REV-01-2#7.8, WC132)',
  pg_temp.state_of('select public.fn_start_cash_refund((select id from public.refund_requests where order_id = ''rs-q''), ''88'', ''110-123-456789'', '' 결제자 '')'), 'WC132');
select pg_temp.expect_text('계좌 거절 기록은 관리자도 직접 고치지 못한다(WC136)',
  pg_temp.state_of('update public.refund_requests set refund_account_rejections = 1 where order_id = ''rs-q'''), 'WC136');
reset role;
update public.refund_requests set refund_account_rejections = 1 where order_id = 'rs-q';
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('고치지 않은 금액은 견적보다 크면 WC039',
  pg_temp.state_of('select public.fn_start_cash_refund((select id from public.refund_requests where order_id = ''rs-q''), ''88'', ''110-123-456789'', '' 결제자 '')'), 'WC039');
select pg_temp.expect_text('금액을 고친다', pg_temp.set_amount('rs-q', 5000, '일부 이용'), 'ok');
select pg_temp.expect_text('고친 금액은 현금 환급으로 넘긴다',
  pg_temp.state_of('select public.fn_start_cash_refund((select id from public.refund_requests where order_id = ''rs-q''), ''88'', ''110-123-456789'', '' 결제자 '')'), 'ok');
select pg_temp.expect_text('받은 계좌는 대장 줄에 숫자만 남는다',
  (select r.refund_bank || '/' || r.refund_account || '/' || r.refund_holder from public.refund_requests r where r.order_id = 'rs-q'), '88/110123456789/결제자');
select pg_temp.expect_text('처리할 수 없는 상태는 WC036', pg_temp.set_amount('rs-q', 4000, '사유'), 'WC036');
reset role;

-- 카드 취소를 보냈는데 결과를 모르면(보낸 금액이나 취소 응답이 남음) 현금 환급을 열지 않는다(REV-01-2#7, 이중 지급 방지).
create function pg_temp.cash_state(p_order_id text) returns text
language sql as $$
  select pg_temp.state_of(format('select public.fn_start_cash_refund(%s, %L, %L, %L)',
    (select id from public.refund_requests where order_id = p_order_id), '88', '110123456789', '결제자'));
$$;
grant execute on function pg_temp.cash_state(text) to authenticated;

select pg_temp.mk_order('rs-unk', 'paid', 10000);
update public.orders set payment_key = 'pk-rs-unk' where id = 'rs-unk';
select pg_temp.mk_req('rs-unk', 1000, 'approved');
update public.refund_requests set refund_account_rejections = 1, card_cancel_refused_at = now(), account_parent_named = true, card_sent_amount = 1000 where order_id = 'rs-unk';
select pg_temp.mk_order('rs-done', 'paid', 10000);
update public.orders set payment_key = 'pk-rs-done' where id = 'rs-done';
select pg_temp.mk_req('rs-done', 1000, 'approved');
update public.refund_requests set refund_account_rejections = 1, toss_cancel = '{"cancelAmount": 1000}' where order_id = 'rs-done';

select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('보낸 금액이 남은 신청은 현금 환급하지 못한다(WC167)', pg_temp.cash_state('rs-unk'), 'WC167');
select pg_temp.expect_text('취소 응답이 남은 신청은 현금 환급하지 못한다(WC167)', pg_temp.cash_state('rs-done'), 'WC167');
select pg_temp.expect_text('보낸 금액은 관리자도 직접 비우지 못한다(WC136)',
  pg_temp.state_of('update public.refund_requests set card_sent_amount = null where order_id = ''rs-unk'''), 'WC136');
select pg_temp.expect_text('취소 응답은 관리자도 직접 비우지 못한다(WC136)',
  pg_temp.state_of('update public.refund_requests set toss_cancel = null where order_id = ''rs-done'''), 'WC136');
reset role;
drop policy rs_spec_update on public.refund_requests;
revoke update on table public.refund_requests from authenticated;
update public.refund_requests set card_sent_amount = null where order_id = 'rs-unk';
select pg_temp.as_user('00000000-0000-0000-0000-00000000f004');
set local role authenticated;
select pg_temp.expect_text('확정 거절로 보낸 금액을 비우면 현금 환급한다', pg_temp.cash_state('rs-unk'), 'ok');
reset role;

do $$ begin raise notice '=== refund-status.spec: 전체 통과 ==='; end $$;

rollback;
