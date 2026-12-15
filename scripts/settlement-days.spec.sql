-- =====================================================================
-- 일일 정산 SQL 스펙: fn_settlement_days, fn_close_settlement (REV-06#1, REV-05#4)
--
-- 실행: 마이그레이션이 전부 적용된 빈 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/settlement-days.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지 않는다.
-- 매출 줄이 없는 DB 를 전제한다(오늘 줄이 있는지를 본다).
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

-- 사람: 학부모 P, 학생 S, 매출 관리 권한이 있는 관리자 A.
select pg_temp.mk_user('00000000-0000-0000-0000-00000000d001', 'sd-parent@t.local', 'parent');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000d002', 'sd-student@t.local', 'student');
select pg_temp.mk_user('00000000-0000-0000-0000-00000000d004', 'sd-admin@t.local', 'teacher');

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002', 'approved', now());

insert into public.admin_resources (key, group_title, label)
values ('revenue', 'sd-spec', '매출 내역'),
       ('salesAdjust', 'sd-spec', '매출조정/매출취소')
on conflict (key) do nothing;
insert into public.admin_members (profile_id, status)
values ('00000000-0000-0000-0000-00000000d004', 'active');
insert into public.admin_member_permissions (profile_id, resource_key, level)
values ('00000000-0000-0000-0000-00000000d004', 'revenue', 'edit'),
       -- 매출조정과 매출취소 함수는 salesAdjust 수정 권한을 본다.
       ('00000000-0000-0000-0000-00000000d004', 'salesAdjust', 'edit');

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
    p_id, '00000000-0000-0000-0000-00000000d001', 'paid', p_id, p_list, p_discount, p_list - p_discount,
    'sd-spec@test.local', p_paid_at,
    '00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000d001',
    'approved', now(), now(), 'parent_pays', '{"card":{"approveNo":"AP-1"}}'::jsonb
  );
  insert into public.order_items (order_id, service_key, name, list_price, price, quantity)
  values (p_id, 'goal', p_id, p_list, p_list, 1)
  returning id into v_item;
  return v_item;
end $$;

-- 결제일이 지난 결제. p_saved 를 주면 그 시각에 저장된 것으로 두고, 비우면 지금 저장된 늦은 결제다.
create function pg_temp.mk_past(p_id text, p_list integer, p_paid_at timestamptz, p_saved timestamptz default null)
returns bigint language plpgsql as $$
declare
  v_item bigint := pg_temp.mk_order(p_id, p_list, 0, p_paid_at);
begin
  if p_saved is not null then
    update public.orders set paid_recorded_at = p_saved where id = p_id;
  end if;
  return v_item;
end $$;

-- 정산일 한 줄: 판매금액/감면액/실납부금액/환불금액/순매출액. 줄이 없으면 'none'.
create function pg_temp.day(p_date date) returns text
language sql as $$
  select coalesce((
    select format('%s/%s/%s/%s/%s', d.sale_amount, d.discount_amount, d.paid_amount, d.refund_amount, d.net_amount)
      from public.fn_settlement_days('Asia/Seoul', p_date, p_date) d
  ), 'none')
$$;

create function pg_temp.today() returns date
language sql as $$ select public.fn_local_date(now(), 'Asia/Seoul') $$;

create function pg_temp.close_day(p_date date) returns void
language sql as $$
  select public.fn_close_settlement('Asia/Seoul', p_date, '00000000-0000-0000-0000-00000000d004')
$$;

create function pg_temp.adjust(p_item bigint, p_before integer, p_after integer) returns void
language sql as $$
  select public.fn_adjust_sale(p_item, '업무실수', p_before, p_after, 'x', null)
$$;

create temp table sd_items (name text primary key, id bigint);

-- ---------------------------------------------------------------------
-- 줄이 생기는 날 (REV-06#1.7)
-- ---------------------------------------------------------------------
insert into sd_items values ('row', pg_temp.mk_past('sd-row', 10000, '2020-01-02 03:00:00+00', '2020-01-02 03:00:00+00'));
select pg_temp.as_user('00000000-0000-0000-0000-00000000d004');
select pg_temp.close_day('2020-01-02');

select pg_temp.adjust((select id from sd_items where name = 'row'), 10000, 10000);
select pg_temp.expect_text('차이가 0인 매출조정만 있는 날에는 줄이 없다', pg_temp.day(pg_temp.today()), 'none');

insert into sd_items values ('cancel', pg_temp.mk_past('sd-cancel', 5000, '2020-01-02 03:00:00+00', '2020-01-02 03:00:00+00'));
select public.fn_cancel_sale('sd-cancel', '업무실수', 'x', null, false);
select pg_temp.expect_text('매출취소만 있는 날에는 줄이 없다', pg_temp.day(pg_temp.today()), 'none');

select pg_temp.adjust((select id from sd_items where name = 'row'), 10000, 7000);
select pg_temp.expect_text('닫힌 날 결제의 0이 아닌 조정 차이는 처리한 날에 줄을 만든다(1.2, 1.5)',
  pg_temp.day(pg_temp.today()), '0/3000/-3000/0/-3000');

-- ---------------------------------------------------------------------
-- 마감 전에 저장된 늦은 결제는 한 번만 센다 (REV-06#1.5)
-- ---------------------------------------------------------------------
-- 4월 20일은 마감하지 않아 4월은 열린 달로 남는다.
select pg_temp.mk_past('sd-april-open', 100, '2020-04-20 03:00:00+00', '2020-04-20 03:00:00+00');
-- 결제일 4월 6일, 저장은 4월 7일(자정을 넘긴 저장). 4월 6일을 그 뒤에 마감한다.
select pg_temp.mk_past('sd-midnight', 100000, '2020-04-06 14:59:00+00', '2020-04-06 15:01:00+00');
select pg_temp.expect_text('닫히지 않은 지난 날은 기록을 제 날에 받는다', pg_temp.day('2020-04-06'), '100000/0/100000/0/100000');
select pg_temp.close_day('2020-04-06');
select pg_temp.expect_text('마감한 날에는 마감 때 금액이 남는다', pg_temp.day('2020-04-06'), '100000/0/100000/0/100000');
select pg_temp.expect_text('마감에 들어간 결제는 저장된 날에 다시 세지 않는다', pg_temp.day('2020-04-07'), 'none');

-- 마감한 뒤에 저장된 결제는 처리한 날에 센다.
create temp table sd_before as select pg_temp.day(pg_temp.today()) as line;
select pg_temp.mk_past('sd-after', 2000, '2020-04-06 03:00:00+00');
select pg_temp.expect_text('마감한 뒤에 저장된 결제는 닫힌 날을 바꾸지 않는다', pg_temp.day('2020-04-06'), '100000/0/100000/0/100000');
select pg_temp.expect_text('마감한 뒤에 저장된 결제는 처리한 날에 센다', pg_temp.day(pg_temp.today()), '2000/3000/-1000/0/-1000');

-- ---------------------------------------------------------------------
-- 닫힌 날의 늦은 결제는 처리한 날의 달이 지나도 남는다 (REV-06#1.5)
-- ---------------------------------------------------------------------
-- 3월은 마감한 하루뿐이다. 늦은 결제는 3월 20일에 처리했다.
select pg_temp.mk_past('sd-march', 1000, '2020-03-05 03:00:00+00', '2020-03-05 03:00:00+00');
select pg_temp.close_day('2020-03-05');
update public.settlement_closings set closed_at = '2020-03-06 03:00:00+00' where settlement_date = '2020-03-05';
select pg_temp.mk_past('sd-march-late', 700, '2020-03-05 03:00:00+00', '2020-03-20 03:00:00+00');
select pg_temp.expect_text('처리한 날의 달이 지나도 그 날의 줄이 남아 마감할 수 있다', pg_temp.day('2020-03-20'), '700/0/700/0/700');

-- ---------------------------------------------------------------------
-- 조정 차이는 그 결제가 세어진 날을 따른다 (REV-05#4.3)
-- ---------------------------------------------------------------------
-- 5월에는 마감한 날 하나와, 조정 차이만 있는 미마감 날(5월 10일) 하나가 있다. 그래서 5월은 아직 닫힌 달이 아니다.
insert into sd_items values ('may-a', pg_temp.mk_past('sd-may-a', 1000, '2020-05-05 03:00:00+00', '2020-05-05 03:00:00+00'));
select pg_temp.close_day('2020-05-05');
update public.settlement_closings set closed_at = '2020-05-06 03:00:00+00' where settlement_date = '2020-05-05';
select pg_temp.adjust((select id from sd_items where name = 'may-a'), 1000, 900);
update public.sale_adjustments set created_at = '2020-05-10 03:00:00+00' where order_id = 'sd-may-a';
-- 결제일 5월 7일, 저장은 6월 1일.
insert into sd_items values ('may-b', pg_temp.mk_past('sd-may-b', 100000, '2020-05-07 03:00:00+00', '2020-06-01 03:00:00+00'));
select pg_temp.expect_text('열린 달의 늦은 결제는 결제일에 센다', pg_temp.day('2020-05-07'), '100000/0/100000/0/100000');
select pg_temp.adjust((select id from sd_items where name = 'may-b'), 100000, 70000);
select pg_temp.expect_text('닫히지 않은 날에 세어진 결제의 조정은 그 날의 금액을 바꾼다',
  pg_temp.day('2020-05-07'), '100000/30000/70000/0/70000');
select pg_temp.expect_text('저장된 날에는 조정 차이가 따로 생기지 않는다', pg_temp.day('2020-06-01'), 'none');

-- ---------------------------------------------------------------------
-- 마감 완료인 달의 날은 닫힌 날이다 (REV-06#1.5)
-- ---------------------------------------------------------------------
-- 1월의 줄은 마감한 1월 2일뿐이라 1월은 마감 완료다. 마감하지 않은 1월 15일로 늦게 온 결제는 처리한 날에 센다.
select pg_temp.mk_past('sd-jan-late', 300, '2020-01-15 03:00:00+00', '2020-02-10 03:00:00+00');
select pg_temp.expect_text('마감 완료인 달의 날에는 줄이 새로 생기지 않는다', pg_temp.day('2020-01-15'), 'none');
select pg_temp.expect_text('마감 완료인 달의 늦은 결제는 처리한 날에 센다', pg_temp.day('2020-02-10'), '300/0/300/0/300');

-- ---------------------------------------------------------------------
-- 끝난 주문에 늦게 온 결제와 그 자동 취소를 짝으로 센다 (REV-06#1.2, 1.8)
-- ---------------------------------------------------------------------
-- 반려한 주문에 늦게 승인된 결제를 토스가 취소했다.
create function pg_temp.late_auto_cancel(p_id text, p_paid_at timestamptz) returns void
language plpgsql as $$
begin
  perform pg_temp.mk_order(p_id, 40000, 0, null);
  update public.orders set status = 'canceled', approval_status = 'rejected', reject_reason = '거절' where id = p_id;
  perform public.fn_record_auto_cancel(p_id, p_paid_at, '카드', '{}'::jsonb, '{}'::jsonb);
end $$;

-- 7월은 마감하지 않은 결제가 있어 열린 달이다.
select pg_temp.mk_past('sd-july-open', 100, '2020-07-20 03:00:00+00', '2020-07-20 03:00:00+00');
select pg_temp.late_auto_cancel('sd-ended-open', '2020-07-05 03:00:00+00');
select pg_temp.expect_text('끝난 주문의 늦은 결제는 결제일의 판매금액과 실납부금액에 든다',
  pg_temp.day('2020-07-05'), '40000/0/40000/0/40000');
select pg_temp.expect_text('그 자동 취소는 대장에 올라간 날의 환불금액에 든다',
  pg_temp.day(pg_temp.today()), '2000/3000/-1000/40000/-41000');

select pg_temp.late_auto_cancel('sd-ended-closed', '2020-01-02 03:00:00+00');
select pg_temp.expect_text('결제일이 닫힌 날이면 그 날은 그대로다', pg_temp.day('2020-01-02'), '10000/0/10000/0/10000');
select pg_temp.expect_text('결제일이 닫힌 날이면 결제와 취소를 처리한 날에 함께 센다',
  pg_temp.day(pg_temp.today()), '42000/3000/39000/80000/-41000');

-- ---------------------------------------------------------------------
-- 순매출액은 실납부금액에서 환불금액을 뺀 값이다 (REV-06#1.3)
-- ---------------------------------------------------------------------
select pg_temp.mk_order('sd-net', 10000, 1000, '2020-09-10 03:00:00+00');
update public.orders set paid_recorded_at = paid_at where id = 'sd-net';
insert into public.manual_refunds (
  order_id, payer_user_id, amount, reason, request_date, refund_kind, refund_method, status,
  window_key, request_fingerprint, created_at, completed_at
) values (
  'sd-net', '00000000-0000-0000-0000-00000000d001', 4000, 'x', '2020-09-10', 'general', '카드취소', 'completed',
  'sd-net', 'sd-net', '2020-09-10 04:00:00+00', '2020-09-10 04:00:00+00'
);
select pg_temp.expect_text('순매출액은 실납부금액에서 환불금액을 뺀다',
  pg_temp.day('2020-09-10'), '10000/1000/9000/4000/5000');

-- ---------------------------------------------------------------------
-- 날과 달은 넘겨받은 시간대로 자른다 (REV-07#2.3)
-- ---------------------------------------------------------------------
-- 같은 결제 시각이 서울에서는 11월 1일, 뉴욕에서는 10월 31일이다.
select pg_temp.mk_past('sd-zone', 777, '2020-10-31 16:00:00+00', '2020-10-31 16:00:00+00');
create function pg_temp.zone_day(p_tz text) returns text
language sql as $$
  select coalesce(string_agg(d.settlement_date::text, ','), 'none')
    from public.fn_settlement_days(p_tz, '2020-10-31', '2020-11-01') d
   where d.sale_amount = 777
$$;
select pg_temp.expect_text('서울 시간대로는 다음 달에 든다', pg_temp.zone_day('Asia/Seoul'), '2020-11-01');
select pg_temp.expect_text('뉴욕 시간대로는 그 달에 든다', pg_temp.zone_day('America/New_York'), '2020-10-31');

-- ---------------------------------------------------------------------
-- 매출 화면의 정산상태는 결제를 세는 날의 마감이다 (REV-01#12.12)
-- ---------------------------------------------------------------------
-- 세는 날/마감 여부. 줄이 없으면 'none'.
create function pg_temp.payment_day(p_item bigint, p_from date default null, p_to date default null) returns text
language sql as $$
  select coalesce((
    select format('%s/%s', d.counted_on, d.closed)
      from public.fn_settlement_payment_days('Asia/Seoul', p_from, p_to) d
     where d.order_item_id = p_item
  ), 'none')
$$;

insert into sd_items values ('state', pg_temp.mk_past('sd-state', 100, '2020-11-10 03:00:00+00', '2020-11-10 03:00:00+00'));
select pg_temp.expect_text('세는 날이 마감되기 전에는 정산대기다(REV-01#12.12)',
  pg_temp.payment_day((select id from sd_items where name = 'state')), '2020-11-10/f');
select pg_temp.close_day('2020-11-10');
select pg_temp.expect_text('일일 정산을 마감하면 그 날 줄이 정산완료가 된다(REV-01#12.12)',
  pg_temp.payment_day((select id from sd_items where name = 'state')), '2020-11-10/t');

-- 12월 20일이 마감 전이라 12월은 열린 달이고, 12월 5일 결제의 늦은 기록은 결제일에 센다.
select pg_temp.mk_past('sd-dec-open', 100, '2020-12-20 03:00:00+00', '2020-12-20 03:00:00+00');
insert into sd_items values ('dec', pg_temp.mk_past('sd-dec-late', 100, '2020-12-05 03:00:00+00', '2021-01-10 03:00:00+00'));
select pg_temp.expect_text('기간 밖에 마감 안 된 날이 있어도 세는 날은 같다(REV-01#12.12)',
  pg_temp.payment_day((select id from sd_items where name = 'dec'), '2020-12-01', '2020-12-10'), '2020-12-05/f');
select pg_temp.expect_text('기간은 세는 날만 거른다(REV-01#12.12)',
  pg_temp.payment_day((select id from sd_items where name = 'dec'), '2020-12-06', null), 'none');

rollback;
