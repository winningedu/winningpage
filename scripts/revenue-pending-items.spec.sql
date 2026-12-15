-- =====================================================================
-- 결제대기 줄 SQL 스펙: 입금 전 가상계좌 주문만 매출 상세의 결제대기 줄이 된다
-- 근거: 어드민 REV-01#12.1, #12.7, #12.8, #12.9(REV-매출과-환불-관리.md:177, 183-185)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   docker exec -i supabase_db_winningpage psql -U postgres -v ON_ERROR_STOP=1 < scripts/revenue-pending-items.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터져 psql 이 비정상 종료한다.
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

create temp table fx (k text primary key, v uuid);
insert into fx values ('s', gen_random_uuid()), ('p', gen_random_uuid());
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) select v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'revenue-pending-' || k || '@spec.test', 'x', now(), now(),
  '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  from fx;
insert into public.profiles (id, name, role, email, member_type, time_zone)
  select v, k, 'user', 'revenue-pending-' || k || '@spec.test', case k when 's' then 'student' else 'parent' end, 'Asia/Seoul' from fx
  on conflict (id) do nothing;

-- 가상계좌를 발급받고 입금을 기다리는 주문. p_status 와 p_raw 로 다른 상태를 만든다.
create function pg_temp.mk_order(p_id text, p_status text, p_raw jsonb, p_created timestamptz) returns void
language plpgsql as $$
begin
  insert into public.orders (id, user_id, parent_profile_id, student_profile_id, status, approval_status, responded_at,
    list_amount, discount_amount, amount, customer_email, method, raw, created_at)
  select p_id, p.v, p.v, s.v, p_status, 'approved', now(), 40000, 10000, 30000, 'x@t.local', '가상계좌', p_raw, p_created
    from pg_temp.fx s, pg_temp.fx p where s.k = 's' and p.k = 'p';
  insert into public.order_items (order_id, name, list_price, price, quantity, service_key)
  values (p_id, 'pending-item', 40000, 30000, 1, 'goal');
end $$;

create function pg_temp.pending_ids() returns text
language sql as $$
  select coalesce(string_agg(order_id, ' ' order by order_id), 'none')
    from public.admin_revenue_pending_items where order_id like 'rvp-%'
$$;

-- 입금을 기다리는 가상계좌 주문
select pg_temp.mk_order('rvp-wait', 'waiting_deposit',
  jsonb_build_object('virtualAccount', jsonb_build_object('dueDate', (now() + interval '3 days')::text)),
  '2020-05-01 03:00:00+00');
-- 카드 결제를 시작만 한 주문, 실패한 주문
select pg_temp.mk_order('rvp-card-start', 'pending', '{}'::jsonb, '2020-05-01 03:00:00+00');
select pg_temp.mk_order('rvp-card-fail', 'failed', '{}'::jsonb, '2020-05-01 03:00:00+00');
-- 입금 전에 취소된 가상계좌, 기한이 지난 가상계좌
select pg_temp.mk_order('rvp-canceled', 'canceled', '{}'::jsonb, '2020-05-01 03:00:00+00');
select pg_temp.mk_order('rvp-expired', 'waiting_deposit',
  jsonb_build_object('virtualAccount', jsonb_build_object('dueDate', (now() - interval '1 day')::text)),
  '2020-05-01 03:00:00+00');

select pg_temp.expect_text('REV-01#12.7: 입금을 기다리는 가상계좌 주문만 결제대기 줄이 된다', pg_temp.pending_ids(), 'rvp-wait');

select pg_temp.expect_text('REV-01#12.8: 결제대기 줄은 결제 일시가 비고 주문을 만든 시각을 싣는다',
  (select (paid_at is null)::text || '/' || (listed_at = '2020-05-01 03:00:00+00'::timestamptz)::text
     from public.admin_revenue_pending_items where order_id = 'rvp-wait'),
  'true/true');

select pg_temp.expect_text('REV-01#12.1: 결제대기 줄의 상태 말은 결제대기다',
  (select status_word from public.admin_revenue_pending_items where order_id = 'rvp-wait'), '결제대기');

select pg_temp.expect_text('REV-01#12.9: 결제대기 줄은 매출 내역 뷰에 들지 않는다',
  (select count(*)::text from public.admin_revenue_items where order_id like 'rvp-%'), '0');

select pg_temp.expect_text('REV-01#12.8: 결제대기 줄의 금액은 정상가 할인 판매가다',
  (select list_amount || '/' || discount_amount || '/' || paid_amount
     from public.admin_revenue_pending_items where order_id = 'rvp-wait'),
  '40000/10000/30000');

-- 입금되면 매출 내역으로 옮겨 가고 결제대기 줄은 사라진다
update public.orders set status = 'paid', paid_at = '2020-05-03 03:00:00+00' where id = 'rvp-wait';
select pg_temp.expect_text('REV-01#12.9: 입금되면 결제대기 줄이 사라진다', pg_temp.pending_ids(), 'none');
select pg_temp.expect_text('REV-01#12.9: 입금되면 결제완료로 입금한 날에 센다',
  (select status_word || '/' || (paid_at = '2020-05-03 03:00:00+00'::timestamptz)::text
     from public.admin_revenue_items where order_id = 'rvp-wait'),
  '결제완료/true');

-- ---------------------------------------------------------------------
-- 끝난 주문에 늦게 온 결제 (REV-06#1.8, 캐논 REV-매출과-환불-관리.md:938)
-- ---------------------------------------------------------------------
-- 반려한 주문에 늦게 승인된 결제를 토스가 취소했다. 결제는 결제일에, 취소는 대장에 올라간 날에 센다.
select pg_temp.mk_order('rvp-late', 'canceled', '{}'::jsonb, '2020-06-01 03:00:00+00');
update public.orders set approval_status = 'rejected', reject_reason = '거절' where id = 'rvp-late';
select public.fn_record_auto_cancel('rvp-late', '2020-06-05 03:00:00+00'::timestamptz, '카드', '{}'::jsonb, '{}'::jsonb);

select pg_temp.expect_text('REV-06#1.8: 끝난 주문의 늦은 결제는 결제일에 매출 줄로 나온다',
  (select (paid_at = '2020-06-05 03:00:00+00'::timestamptz)::text || '/' || list_amount || '/' || discount_amount || '/' || paid_amount
     from public.admin_revenue_items where order_id = 'rvp-late'),
  'true/40000/10000/30000');

select pg_temp.expect_text('REV-06#1.8: 늦은 결제의 자동 취소는 환불 대장에 올라간 날로 센다',
  (select (processed_at >= now() - interval '1 minute')::text || '/' || status || '/' || refund_amount
     from public.admin_refund_ledger where order_id = 'rvp-late'),
  'true/completed/30000');

select pg_temp.expect_text('REV-06#1.8: 결제대기 뷰에는 끝난 주문이 들지 않는다', pg_temp.pending_ids(), 'none');

rollback;
