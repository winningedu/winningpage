-- =====================================================================
-- 지연배상금 열과 대장 뷰 SQL 스펙: refund_requests.card_bill_paid_on, late_compensation, admin_refund_ledger (REV-02#1.17, REV-02#1.18)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/refund-late-compensation.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지 않는다.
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

select pg_temp.mk_order('RC-ORD-1', 100000);
select pg_temp.mk_order('RC-ORD-2', 50000);

-- 시스템 신청(자동 취소 실패)과 일반 신청. 둘 다 완료 상태다.
insert into public.refund_requests (
  user_id, order_id, order_name, amount, reason, status, student_profile_id, parent_profile_id,
  requested_by, approval_status, approval_responded_at, gross_amount, created_by_system,
  completed_at, refund_method, processed_by
) values
  ('00000000-0000-0000-0000-00000000e001', 'RC-ORD-1', 'RC-ORD-1', 100000, '자동 취소 실패', 'completed',
   '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
   '00000000-0000-0000-0000-00000000e001', 'approved', now(), 100000, true,
   now(), '계좌이체', '00000000-0000-0000-0000-00000000e004'),
  ('00000000-0000-0000-0000-00000000e001', 'RC-ORD-2', 'RC-ORD-2', 50000, '단순 변심', 'completed',
   '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
   '00000000-0000-0000-0000-00000000e001', 'approved', now(), 50000, false,
   now(), '계좌이체', '00000000-0000-0000-0000-00000000e004');

-- 1. 시스템 신청이 아니면 카드 대금 날짜와 송금 기록을 둘 수 없다.
select pg_temp.expect_text('일반 신청의 카드 대금 날짜는 CHECK 로 막힌다',
  pg_temp.state_of($$update public.refund_requests set card_bill_paid_on = date '2026-12-10' where order_id = 'RC-ORD-2'$$),
  '23514');
select pg_temp.expect_text('일반 신청의 지연배상금 기록은 CHECK 로 막힌다',
  pg_temp.state_of($$update public.refund_requests set late_compensation = '{"amount":1}'::jsonb where order_id = 'RC-ORD-2'$$),
  '23514');

-- 2. 시스템 신청에는 둘 수 있고, 대장 뷰는 계좌를 가리고 처리자를 이름으로 싣되 환불금액은 그대로다.
update public.refund_requests
   set card_bill_paid_on = date '2026-12-10',
       late_compensation = jsonb_build_object(
         'amount', 206, 'late_days', 5, 'sent_at', '2026-12-14T01:00:00Z',
         'bank', '국민', 'account', '12345678901234', 'holder', '홍길동',
         'by', '00000000-0000-0000-0000-00000000e004')
 where order_id = 'RC-ORD-1';

select pg_temp.expect_text('대장 줄의 환불금액은 지연배상금과 무관하게 결제 전액이다',
  (select refund_amount::text from public.admin_refund_ledger where source = 'request' and order_id = 'RC-ORD-1'),
  '100000');
select pg_temp.expect_text('대장 줄의 지연배상금 금액',
  (select late_compensation ->> 'amount' from public.admin_refund_ledger where source = 'request' and order_id = 'RC-ORD-1'),
  '206');
select pg_temp.expect_text('대장 줄의 계좌번호는 끝 네 자리만 남긴다',
  (select late_compensation ->> 'account_masked' from public.admin_refund_ledger where source = 'request' and order_id = 'RC-ORD-1'),
  '**********1234');
select pg_temp.expect_text('대장 줄은 전체 계좌번호를 싣지 않는다',
  (select (late_compensation ? 'account')::text from public.admin_refund_ledger where source = 'request' and order_id = 'RC-ORD-1'),
  'false');
select pg_temp.expect_text('대장 줄의 처리자는 이름이다',
  (select late_compensation ->> 'by_name' from public.admin_refund_ledger where source = 'request' and order_id = 'RC-ORD-1'),
  'rc-admin@t.local');
select pg_temp.expect_text('지연배상금이 없는 줄은 null 이다',
  (select (late_compensation is null)::text from public.admin_refund_ledger where source = 'request' and order_id = 'RC-ORD-2'),
  'true');

rollback;
