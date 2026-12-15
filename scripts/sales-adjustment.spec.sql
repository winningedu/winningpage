-- =====================================================================
-- 매출조정과 매출취소 SQL 스펙: fn_adjust_sale, fn_cancel_sale, admin_revenue_items, fn_settlement_days (REV-05, REV-06#1)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/sales-adjustment.spec.sql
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

-- 사람: 학부모 P, 학생 S, 매출조정/매출취소 권한이 있는 관리자 A, 매출/환불 관리 권한만 있는 관리자 B.
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e001', 'sa-parent@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e002', 'sa-student@t.local', 'student');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e004', 'sa-admin@t.local', 'teacher');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000e005', 'sa-revenue@t.local', 'teacher');

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000e002', 'approved', now());

insert into public.admin_resources (key, group_title, label)
values ('revenue', 'sa-spec', '매출 내역'), ('salesAdjust', 'sa-spec', '매출조정/매출취소')
on conflict (key) do nothing;
insert into public.admin_members (profile_id, status)
values ('00000000-0000-0000-0000-00000000e004', 'active'), ('00000000-0000-0000-0000-00000000e005', 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
values ('00000000-0000-0000-0000-00000000e004', 'salesAdjust', 'edit'),
  ('00000000-0000-0000-0000-00000000e005', 'revenue', 'edit');

-- 학부모가 결제한 항목 한 개짜리 주문.
create function pg_temp.mk_order(p_id text, p_list integer, p_discount integer,
  p_paid_at timestamptz default now()) returns bigint
language plpgsql as $$
declare
  v_item bigint;
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    paid_at, student_profile_id, parent_profile_id,
    approval_status, requested_at, responded_at, approval_method, raw
  ) values (
    p_id, '00000000-0000-0000-0000-00000000e001', 'paid', p_id, p_list, p_discount, p_list - p_discount,
    'sa-spec@test.local', p_paid_at,
    '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e001',
    'approved', now(), now(), 'parent_pays', '{"card":{"approveNo":"AP-1"}}'::jsonb
  );
  insert into public.order_items (order_id, service_key, name, list_price, price, quantity)
  values (p_id, 'goal', p_id, p_list, p_list, 1)
  returning id into v_item;
  return v_item;
end $$;

create function pg_temp.amounts(p_item bigint) returns text
language sql as $$
  select format('%s/%s/%s', i.list_amount, i.discount_amount, i.paid_amount)
    from public.admin_revenue_items i
   where i.order_item_id = p_item
$$;

create temp table sa_items (name text primary key, id bigint);

-- ---------------------------------------------------------------------
-- 매출조정 (REV-05#3, #4)
-- ---------------------------------------------------------------------
insert into sa_items values ('adj', pg_temp.mk_order('sa-adj', 100000, 10000));
select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');

select pg_temp.expect_text('조정 전: 판매금액/감면액/실납부금액',
  pg_temp.amounts((select id from sa_items where name = 'adj')), '100000/10000/90000');

select public.fn_adjust_sale((select id from sa_items where name = 'adj'), '업무실수', 90000, 70000, '금액 오입력', '  ');
select pg_temp.expect_text('판매금액보다 작게 조정하면 차액이 감면액이고 바로 반영된다(4.2, 4.5)',
  pg_temp.amounts((select id from sa_items where name = 'adj')), '100000/30000/70000');
select pg_temp.expect_text('처리자를 비우면 "관리자"(3.5), 처리 계정과 처리 일시를 남긴다(9.1)',
  (select format('%s/%s/%s', a.processor_name, a.created_by, a.created_at is not null)
     from public.sale_adjustments a where a.order_id = 'sa-adj'),
  '관리자/00000000-0000-0000-0000-00000000e004/t');

select public.fn_adjust_sale((select id from sa_items where name = 'adj'), '특수사항', 70000, 120000, '추가 결제분', '김처리');
select pg_temp.expect_text('판매금액보다 크게 조정하면 판매금액을 바꾼다(4.2)',
  pg_temp.amounts((select id from sa_items where name = 'adj')), '120000/0/120000');

select public.fn_adjust_sale((select id from sa_items where name = 'adj'), '기타사항', 120000, 110000, '다시 정정', '김처리');
select pg_temp.expect_text('바뀐 판매금액에서 작게 조정하면 감면액만 생긴다(4.2)',
  pg_temp.amounts((select id from sa_items where name = 'adj')), '120000/10000/110000');

select pg_temp.expect_text('조정 이력은 전후 금액과 처리자까지 모두 남는다(9.1)',
  (select string_agg(format('%s>%s:%s', a.before_paid, a.after_paid, a.processor_name), ',' order by a.id)
     from public.sale_adjustments a where a.order_id = 'sa-adj'),
  '90000>70000:관리자,70000>120000:김처리,120000>110000:김처리');

select pg_temp.expect_text('화면이 본 조정 전 금액이 지금과 다르면 거절한다',
  pg_temp.state_of(format($q$select public.fn_adjust_sale(%s, '업무실수', 90000, 1000, 'x', null)$q$,
    (select id from sa_items where name = 'adj'))), 'WC181');
select pg_temp.expect_text('조정 유형은 셋 중 하나다',
  pg_temp.state_of(format($q$select public.fn_adjust_sale(%s, '다른것', 110000, 1000, 'x', null)$q$,
    (select id from sa_items where name = 'adj'))), '22023');
select pg_temp.expect_text('세부 내용은 비울 수 없다',
  pg_temp.state_of(format($q$select public.fn_adjust_sale(%s, '업무실수', 110000, 1000, '  ', null)$q$,
    (select id from sa_items where name = 'adj'))), '22023');
select pg_temp.expect_text('조정 후 금액은 0 이상이다',
  pg_temp.state_of(format($q$select public.fn_adjust_sale(%s, '업무실수', 110000, -1, 'x', null)$q$,
    (select id from sa_items where name = 'adj'))), '22023');
select pg_temp.expect_text('없는 매출 줄은 거절한다',
  pg_temp.state_of($q$select public.fn_adjust_sale(-1, '업무실수', 0, 0, 'x', null)$q$), 'WC010');

select pg_temp.as_user('00000000-0000-0000-0000-00000000e001');
select pg_temp.expect_text('매출 관리 권한이 없으면 거절한다',
  pg_temp.state_of(format($q$select public.fn_adjust_sale(%s, '업무실수', 110000, 1000, 'x', null)$q$,
    (select id from sa_items where name = 'adj'))), '42501');
select pg_temp.as_user('00000000-0000-0000-0000-00000000e005');
select pg_temp.expect_text('매출/환불 관리 수정 권한만으로는 조정하지 못한다',
  pg_temp.state_of(format($q$select public.fn_adjust_sale(%s, '업무실수', 110000, 1000, 'x', null)$q$,
    (select id from sa_items where name = 'adj'))), '42501');

select pg_temp.expect_text('조정 이력은 함수로만 쌓인다(서버 키도 직접 쓰지 못한다)',
  format('%s/%s/%s/%s',
    has_table_privilege('service_role', 'public.sale_adjustments', 'select'),
    has_table_privilege('service_role', 'public.sale_adjustments', 'insert'),
    has_table_privilege('service_role', 'public.sale_adjustments', 'update'),
    has_table_privilege('authenticated', 'public.sale_adjustments', 'select')),
  't/f/f/f');

-- ---------------------------------------------------------------------
-- 매출취소 (REV-05#5, #6)
-- ---------------------------------------------------------------------
insert into sa_items values ('cancel', pg_temp.mk_order('sa-cancel', 50000, 5000));
select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');

select pg_temp.expect_text('취소 전 정산상태는 결제 상태다',
  (select i.status_word from public.admin_revenue_items i where i.order_id = 'sa-cancel'), '결제완료');

select public.fn_cancel_sale('sa-cancel', '업무실수', ' 중복 등록 ', '', false);
select pg_temp.expect_text('취소하면 매출 내역의 정산상태가 매출취소가 되고 금액은 그대로다(6.1, 6.7)',
  (select format('%s/%s/%s', i.status_word, i.status_partial, pg_temp.amounts(i.order_item_id))
     from public.admin_revenue_items i where i.order_id = 'sa-cancel'),
  '매출취소/f/50000/5000/45000');
select pg_temp.expect_text('취소 명단에 실납부금액, 유형, 내용, 처리자, 처리 일시를 남긴다(3.5, 9.1)',
  (select format('%s/%s/%s/%s/%s/%s/%s', c.amount, c.cancel_type, c.detail, c.processor_name, c.created_by,
            c.created_at is not null, c.refund_request_id is null)
     from public.sale_cancellations c where c.order_id = 'sa-cancel'),
  '45000/업무실수/중복 등록/관리자/00000000-0000-0000-0000-00000000e004/t/t');
select pg_temp.expect_text('환불이 필요 없으면 환불 신청을 만들지 않는다',
  (select count(*)::text from public.refund_requests r where r.order_id = 'sa-cancel'), '0');

select pg_temp.expect_text('이미 취소된 매출 건은 다시 취소하지 못한다(2.4)',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-cancel', '업무실수', '다시', null, false)$q$), 'WC180');
select pg_temp.expect_text('이미 취소된 매출 건은 조정하지 못한다(2.4)',
  pg_temp.state_of(format($q$select public.fn_adjust_sale(%s, '업무실수', 45000, 1000, 'x', null)$q$,
    (select id from sa_items where name = 'cancel'))), 'WC180');

select public.fn_cancel_sale('sa-adj', '기타사항', '조정한 건 취소', null, false);
select pg_temp.expect_text('조정한 건의 취소 금액은 조정 후 실납부금액이다',
  (select c.amount::text from public.sale_cancellations c where c.order_id = 'sa-adj'), '110000');

select pg_temp.expect_text('취소 유형은 셋 중 하나다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-cancel', '다른것', 'x', null, false)$q$), '22023');
select pg_temp.expect_text('취소 사유는 비울 수 없다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-cancel', '업무실수', ' ', null, false)$q$), '22023');
select pg_temp.expect_text('없는 주문은 거절한다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-none', '업무실수', 'x', null, false)$q$), 'WC010');

insert into sa_items values ('cancel-deny', pg_temp.mk_order('sa-cancel-deny', 1000, 0));
select pg_temp.as_user('00000000-0000-0000-0000-00000000e001');
select pg_temp.expect_text('매출 관리 권한이 없으면 취소하지 못한다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-cancel-deny', '업무실수', 'x', null, false)$q$), '42501');
select pg_temp.as_user('00000000-0000-0000-0000-00000000e005');
select pg_temp.expect_text('매출/환불 관리 수정 권한만으로는 취소하지 못한다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-cancel-deny', '업무실수', 'x', null, false)$q$), '42501');

select pg_temp.expect_text('취소 명단도 함수로만 쌓인다',
  format('%s/%s/%s/%s',
    has_table_privilege('service_role', 'public.sale_cancellations', 'select'),
    has_table_privilege('service_role', 'public.sale_cancellations', 'insert'),
    has_table_privilege('service_role', 'public.sale_cancellations', 'delete'),
    has_table_privilege('authenticated', 'public.sale_cancellations', 'select')),
  't/f/f/f');

-- ---------------------------------------------------------------------
-- 연계 환불 신청 (REV-05#5.2, #6.2)
-- ---------------------------------------------------------------------
insert into sa_items values ('link', pg_temp.mk_order('sa-link', 80000, 8000));
insert into sa_items values ('link-open', pg_temp.mk_order('sa-link-open', 40000, 0));
insert into sa_items values ('link-done', pg_temp.mk_order('sa-link-done', 30000, 0));
insert into sa_items values ('link-part', pg_temp.mk_order('sa-link-part', 30000, 0));

create function pg_temp.mk_refund(p_order text, p_amount integer, p_status text) returns void
language sql as $$
  insert into public.refund_requests (
    user_id, order_id, order_name, amount, status, student_profile_id, parent_profile_id,
    requested_by, approval_status, approval_responded_at, terms_version
  )
  select o.user_id, o.id, o.order_name, p_amount, p_status, o.student_profile_id, o.parent_profile_id,
    o.user_id, 'approved', now(), 'v10'
    from public.orders o where o.id = p_order
$$;
select pg_temp.mk_refund('sa-link-open', 1000, 'requested');
select pg_temp.mk_refund('sa-link-done', 30000, 'completed');
select pg_temp.mk_refund('sa-link-part', 10000, 'completed');

select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');

select pg_temp.expect_text('환불이 필요하면 취소가 만든 환불 신청 번호를 돌려준다(5.2, 6.2)',
  ((select (public.fn_cancel_sale('sa-link', '특수사항', '수강 불가', null, true)).refund_request_id) is not null)::text,
  'true');
select pg_temp.expect_text('연계 환불 신청은 승인 상태이고 사유 앞에 연계 표시를 붙인다(6.2)',
  (select format('%s/%s/%s/%s/%s/%s/%s/%s', r.status, r.approval_status, r.reason, r.amount, r.gross_amount,
            r.order_item_id is null, r.created_by_system, r.id = c.refund_request_id)
     from public.refund_requests r join public.sale_cancellations c on c.order_id = r.order_id
    where r.order_id = 'sa-link'),
  'approved/approved/[매출조정/매출취소 연계] 수강 불가/72000/72000/t/f/t');

select public.fn_cancel_sale('sa-link-part', '특수사항', 'x', null, true);
select pg_temp.expect_text('이미 일부 환불한 건은 남은 금액만 신청한다',
  (select r.amount::text from public.refund_requests r
     join public.sale_cancellations c on c.refund_request_id = r.id
    where c.order_id = 'sa-link-part'),
  '20000');

select pg_temp.expect_text('열려 있는 환불 신청이 있으면 연계 신청을 만들지 않고 거절한다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-link-open', '특수사항', 'x', null, true)$q$), 'WC183');
select pg_temp.expect_text('거절하면 매출취소도 남지 않는다(한 트랜잭션)',
  (select count(*)::text from public.sale_cancellations c where c.order_id = 'sa-link-open'), '0');

select pg_temp.expect_text('돌려줄 금액이 없으면 환불 연계를 거절한다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-link-done', '특수사항', 'x', null, true)$q$), 'WC184');
select pg_temp.expect_text('환불 연계 없이는 취소할 수 있다',
  pg_temp.state_of($q$select public.fn_cancel_sale('sa-link-done', '특수사항', 'x', null, false)$q$), 'ok');

-- ---------------------------------------------------------------------
-- 일일 정산의 매출조정 (REV-05#4.3, REV-06#1)
-- ---------------------------------------------------------------------
-- 지난 날의 결제를 만든다(저장된 시각도 그 날).
create function pg_temp.mk_past(p_id text, p_list integer, p_discount integer, p_paid_at timestamptz) returns bigint
language plpgsql as $$
declare
  v_item bigint := pg_temp.mk_order(p_id, p_list, p_discount, p_paid_at);
begin
  update public.orders set paid_recorded_at = p_paid_at where id = p_id;
  return v_item;
end $$;

-- 정산일 한 줄: 판매금액/감면액/실납부금액/순매출액. 줄이 없으면 'none'.
create function pg_temp.day(p_date date) returns text
language sql as $$
  select coalesce((
    select format('%s/%s/%s/%s', d.sale_amount, d.discount_amount, d.paid_amount, d.net_amount)
      from public.fn_settlement_days('Asia/Seoul', p_date, p_date) d
  ), 'none')
$$;

create temp table sa_today (sale numeric, discount numeric, paid numeric);
create function pg_temp.mark_today() returns void
language sql as $$
  delete from sa_today;
  insert into sa_today
  select coalesce(sum(d.sale_amount), 0), coalesce(sum(d.discount_amount), 0), coalesce(sum(d.paid_amount), 0)
    from public.fn_settlement_days('Asia/Seoul',
      public.fn_local_date(now(), 'Asia/Seoul'), public.fn_local_date(now(), 'Asia/Seoul')) d
$$;
create function pg_temp.today_diff() returns text
language sql as $$
  select format('%s/%s/%s',
      coalesce(sum(d.sale_amount), 0) - max(t.sale),
      coalesce(sum(d.discount_amount), 0) - max(t.discount),
      coalesce(sum(d.paid_amount), 0) - max(t.paid))
    from sa_today t
    left join public.fn_settlement_days('Asia/Seoul',
      public.fn_local_date(now(), 'Asia/Seoul'), public.fn_local_date(now(), 'Asia/Seoul')) d on true
$$;

insert into sa_items values ('day1', pg_temp.mk_past('sa-day1', 100000, 10000, '2020-03-02 03:00:00+00'));
insert into sa_items values ('day2', pg_temp.mk_past('sa-day2', 100000, 0, '2020-03-03 03:00:00+00'));
insert into sa_items values ('day3', pg_temp.mk_past('sa-day3', 50000, 0, '2020-03-04 03:00:00+00'));
select pg_temp.as_user('00000000-0000-0000-0000-00000000e004');

select public.fn_close_settlement('Asia/Seoul', '2020-03-02', '00000000-0000-0000-0000-00000000e004');
select pg_temp.mark_today();
select public.fn_adjust_sale((select id from sa_items where name = 'day1'), '업무실수', 90000, 70000, 'x', null);
select pg_temp.expect_text('닫힌 날의 금액은 고치지 않는다(4.3)', pg_temp.day('2020-03-02'), '100000/10000/90000/90000');
select pg_temp.expect_text('닫힌 날 결제의 조정 차이는 처리한 날의 같은 칸에 더한다. 음수일 수 있다(4.3)',
  pg_temp.today_diff(), '0/20000/-20000');

select pg_temp.mark_today();
select public.fn_adjust_sale((select id from sa_items where name = 'day2'), '특수사항', 100000, 130000, 'x', null);
select pg_temp.expect_text('닫히지 않은 날이면 그 날의 금액이 바뀐다(4.3)', pg_temp.day('2020-03-03'), '130000/0/130000/130000');
select pg_temp.expect_text('닫히지 않은 날의 조정은 처리한 날에 더하지 않는다', pg_temp.today_diff(), '0/0/0');

select public.fn_adjust_sale((select id from sa_items where name = 'day3'), '업무실수', 50000, 40000, 'x', null);
select public.fn_close_settlement('Asia/Seoul', '2020-03-04', '00000000-0000-0000-0000-00000000e004');
select pg_temp.expect_text('조정한 뒤에 마감하면 조정한 금액이 그 날에 찍힌다', pg_temp.day('2020-03-04'), '50000/10000/40000/40000');
select pg_temp.expect_text('마감 전에 한 조정은 처리한 날에 다시 세지 않는다', pg_temp.today_diff(), '0/0/0');

select public.fn_close_settlement('Asia/Seoul', '2020-03-03', '00000000-0000-0000-0000-00000000e004');
select pg_temp.mark_today();
select public.fn_adjust_sale((select id from sa_items where name = 'day2'), '기타사항', 130000, 100000, 'x', null);
select pg_temp.expect_text('마감 전 조정은 찍어 둔 줄에 남고', pg_temp.day('2020-03-03'), '130000/0/130000/130000');
select pg_temp.expect_text('마감 뒤 조정의 차이만 처리한 날에 센다', pg_temp.today_diff(), '0/30000/-30000');

rollback;
