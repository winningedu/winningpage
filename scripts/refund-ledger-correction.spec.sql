-- =====================================================================
-- 환불 처리 대장 정정 SQL 스펙: fn_correct_refund_ledger_line, admin_refund_ledger (REV-04#8, REV-06#1)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/refund-ledger-correction.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지 않는다.
-- 단언 실패는 예외로 터져 psql 이 비정상 종료(ON_ERROR_STOP)한다.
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

create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

grant execute on function pg_temp.expect_text(text, text, text) to authenticated;
grant execute on function pg_temp.state_of(text) to authenticated;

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

-- 사람: 학부모 P, 학생 S, 환불 처리 권한(edit)이 있는 관리자 A, 보기만 되는 관리자 V.
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e001', 'rc-parent@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e002', 'rc-student@t.local', 'student');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e004', 'rc-admin@t.local', 'teacher');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e005', 'rc-viewer@t.local', 'teacher');

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000e002', 'approved', now());

insert into public.admin_resources (key, group_title, label)
values ('refundRequests', 'rc-spec', '환불 처리')
on conflict (key) do nothing;
insert into public.admin_members (profile_id, status)
values ('00000000-0000-0000-0000-00000000e004', 'active'), ('00000000-0000-0000-0000-00000000e005', 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
values ('00000000-0000-0000-0000-00000000e004', 'refundRequests', 'edit'),
       ('00000000-0000-0000-0000-00000000e005', 'refundRequests', 'view');

create function pg_temp.mk_order(p_id text, p_amount integer) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    paid_at, student_profile_id, parent_profile_id,
    approval_status, requested_at, responded_at, approval_method
  ) values (
    p_id, '00000000-0000-0000-0000-00000000e001', 'paid', p_id, p_amount, 0, p_amount, 'rc-spec@test.local',
    now(), '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
    'approved', now(), now(), 'parent_pays'
  );
end $$;

-- 온라인 환불 신청 한 건. 현금처리중이면 올라간 시각을 p_posted 로 둔다.
create function pg_temp.mk_req(p_order_id text, p_amount integer, p_status text,
  p_posted timestamptz default now()) returns bigint
language plpgsql as $$
declare v_id bigint;
begin
  insert into public.refund_requests (
    user_id, order_id, amount, status, reason,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, completed_at, cash_pending_at,
    refund_method, refund_bank, refund_account, refund_holder, account_parent_named, processed_by
  ) values (
    '00000000-0000-0000-0000-00000000e001', p_order_id, p_amount, p_status, '고객 사유',
    '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-00000000e001',
    'approved', now(),
    case when p_status = 'completed' then p_posted end,
    case when p_status = 'cash_pending' then p_posted end,
    case when p_status = 'cash_pending' then '현금환급' end,
    '88', '110123456789', '결제자', true,
    case when p_status in ('cash_pending', 'completed') then '00000000-0000-0000-0000-00000000e004'::uuid end
  ) returning id into v_id;
  return v_id;
end $$;

create function pg_temp.mk_man(p_order_id text, p_amount integer, p_status text, p_window_key text,
  p_posted timestamptz default now()) returns bigint
language plpgsql as $$
declare v_id bigint;
begin
  insert into public.manual_refunds (
    order_id, payer_user_id, amount, reason, request_date, refund_kind, refund_method,
    status, window_key, request_fingerprint, cash_pending_at, completed_at, processed_by
  ) values (
    p_order_id, '00000000-0000-0000-0000-00000000e001', p_amount, '수기 사유', current_date,
    'general', '계좌이체', p_status, p_window_key, 'fp-' || p_window_key,
    case when p_status = 'cash_pending' then p_posted end,
    case when p_status = 'completed' then p_posted end,
    '00000000-0000-0000-0000-00000000e004'
  ) returning id into v_id;
  return v_id;
end $$;

-- 대장 한 원천의 줄을 'source:status:금액' 으로 이어 붙여 본다(주문 하나, 줄 순서는 source 다음 금액).
create function pg_temp.lines(p_order_id text) returns text
language sql security definer as $$
  select coalesce(string_agg(l.source || ':' || l.status || ':' || l.refund_amount, ' | ' order by l.source, l.refund_amount), '')
    from public.admin_refund_ledger l where l.order_id = p_order_id;
$$;
grant execute on function pg_temp.lines(text) to authenticated;

create function pg_temp.day_refund(p_day date) returns numeric
language sql as $$
  select coalesce((select d.refund_amount from public.fn_settlement_days('UTC', p_day, p_day) d), 0);
$$;

-- 8.3 현금처리중 온라인 신청 줄 하나(이틀 전에 올라감)와 수동처리 줄 하나.
select pg_temp.mk_order('rc-req', 100000);
select pg_temp.mk_order('rc-man', 100000);
select pg_temp.mk_order('rc-done', 100000);
select pg_temp.mk_req('rc-req', 30000, 'cash_pending', now() - interval '2 days');
select pg_temp.mk_man('rc-man', 20000, 'cash_pending', 'rc-man-w1', now() - interval '2 days');
select pg_temp.mk_req('rc-done', 10000, 'completed');

select pg_temp.expect_text('정정 전 최대 환불 금액', public.fn_refund_max_amount('rc-req')::text, '70000');
select pg_temp.expect_text('정정 전 어제 아닌 이틀 전 환불금액에 든다',
  (pg_temp.day_refund(((now() at time zone 'utc')::date) - 2) >= 30000)::text, 'true');

-- 정정은 환불처리 권한이 있는 관리자만(REV-04#8.4).
select pg_temp.as_user('00000000-0000-0000-0000-00000000e005');
set local role authenticated;
select pg_temp.expect_text('보기만 되는 관리자는 정정하지 못한다',
  pg_temp.state_of('select public.fn_correct_refund_ledger_line(''request'', (select id from public.refund_requests where order_id = ''rc-req''), ''잘못 올림'')'), '42501');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');
set local role authenticated;
select pg_temp.expect_text('사유가 비면 정정하지 못한다(REV-04#8.4)',
  pg_temp.state_of('select public.fn_correct_refund_ledger_line(''request'', (select id from public.refund_requests where order_id = ''rc-req''), ''  '')'), '22023');
select pg_temp.expect_text('처리완료 줄은 정정하지 못한다(REV-04#8.3)',
  pg_temp.state_of('select public.fn_correct_refund_ledger_line(''request'', (select id from public.refund_requests where order_id = ''rc-done''), ''돈이 나갔다'')'), 'WC036');
reset role;

-- 정정 전 정산 합계를 읽어 둔다(서버 전용 함수라 기본 역할로 읽는다).
create temp table before_days as
select pg_temp.day_refund(((now() at time zone 'utc')::date) - 2) as d2, pg_temp.day_refund((now() at time zone 'utc')::date) as d0;
grant select on before_days to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');
set local role authenticated;
select pg_temp.expect_text('권한 있는 관리자가 사유와 함께 정정한다',
  pg_temp.state_of('select public.fn_correct_refund_ledger_line(''request'', (select id from public.refund_requests where order_id = ''rc-req''), ''송금하지 못함'')'), 'ok');
select pg_temp.expect_text('원래 줄은 정정, 정정 줄은 음수 금액 하나',
  pg_temp.lines('rc-req'), 'corrected:corrected:30000 | correction:corrected:-30000');
select pg_temp.expect_text('같은 줄을 한 번 더 정정하지 못한다(WC036)',
  pg_temp.state_of('select public.fn_correct_refund_ledger_line(''request'', (select id from public.refund_requests where order_id = ''rc-req''), ''또'')'), 'WC036');
reset role;

select pg_temp.expect_text('신청은 승인으로 돌아간다(REV-04#8.5)',
  (select status from public.refund_requests where order_id = 'rc-req'), 'approved');
select pg_temp.expect_text('원래 줄은 금액과 올라간 날을 그대로 둔다',
  (select l.refund_amount || '/' || (l.processed_at <= now() - interval '47 hours')
     from public.admin_refund_ledger l where l.order_id = 'rc-req' and l.source = 'corrected'), '30000/true');
select pg_temp.expect_text('정정 줄에 처리한 사람과 사유가 남는다',
  (select l.processed_by_name || '/' || l.reason_label
     from public.admin_refund_ledger l where l.order_id = 'rc-req' and l.source = 'correction'),
  'rc-admin@t.local/송금하지 못함 (정정, 원래 줄 신청 #' || (select id from public.refund_requests where order_id = 'rc-req') || ')');
select pg_temp.expect_text('정정 줄은 정정한 시각에 올라간다',
  (select (l.processed_at > now() - interval '1 minute')::text from public.admin_refund_ledger l where l.order_id = 'rc-req' and l.source = 'correction'), 'true');
select pg_temp.expect_text('거둔 금액만큼 다시 돌려줄 수 있다(최대 환불 금액)', public.fn_refund_max_amount('rc-req')::text, '100000');

-- 정정한 줄은 완료 처리 대상이 아니다(REV-04#8.3). 신청이 승인으로 돌아가 완료 처리는 WC036 이다.
select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');
set local role authenticated;
select pg_temp.expect_text('정정한 줄은 완료 처리하지 못한다',
  pg_temp.state_of('select public.fn_complete_cash_refund((select id from public.refund_requests where order_id = ''rc-req''), ''증빙'')'), 'WC036');
reset role;

-- 8.5 정정 줄은 대장에 올라간 날의 환불금액에 음수로 든다. 원래 줄의 날은 그대로이고 정정한 날에 -30000 이 더해진다.
select pg_temp.expect_text('원래 줄이 올라간 날의 환불금액은 그대로',
  pg_temp.day_refund(((now() at time zone 'utc')::date) - 2)::text, (select d2::text from before_days));
select pg_temp.expect_text('정정한 날의 환불금액에 음수로 든다',
  pg_temp.day_refund((now() at time zone 'utc')::date)::text, (select (d0 - 30000)::text from before_days));

-- 정정한 신청은 다시 현금 환급으로 올릴 수 있다. 정정한 두 줄은 그대로 남고 새 줄이 더 생긴다.
select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');
set local role authenticated;
select pg_temp.expect_text('정정한 신청을 다시 환불처리한다',
  pg_temp.state_of('select public.fn_start_cash_refund((select id from public.refund_requests where order_id = ''rc-req''), ''88'', ''110123456789'', ''결제자'')'), 'ok');
select pg_temp.expect_text('새 줄이 더해진다',
  pg_temp.lines('rc-req'), 'corrected:corrected:30000 | correction:corrected:-30000 | request:cash_pending:30000');
reset role;

-- 수동처리 줄도 같다. 신청이 없어 돌아갈 곳은 없다.
select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');
set local role authenticated;
select pg_temp.expect_text('수동처리 현금처리중 줄을 정정한다',
  pg_temp.state_of('select public.fn_correct_refund_ledger_line(''manual'', (select id from public.manual_refunds where order_id = ''rc-man''), ''수기 정정'')'), 'ok');
select pg_temp.expect_text('수동처리도 원래 줄과 음수 줄이다',
  pg_temp.lines('rc-man'), 'corrected:corrected:20000 | correction:corrected:-20000');
reset role;
select pg_temp.expect_text('수동처리 최대 환불 금액도 돌아온다', public.fn_refund_max_amount('rc-man')::text, '100000');

do $$ begin raise notice '=== refund-ledger-correction.spec: 전체 통과 ==='; end $$;

rollback;
