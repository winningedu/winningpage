-- =====================================================================
-- 매출 상세 줄의 금액 SQL 스펙: 상품 자체 할인은 그 줄에 두고 쿠폰 할인만 개별 정가 비율로 나눈다
-- 근거: 어드민 REV-01#13.7(REV-매출과-환불-관리.md:202), 약관 제33조의3 ② 2호
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/b2b-revenue-items.spec.sql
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
  'revenue-items-' || k || '@spec.test', 'x', now(), now(),
  '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  from fx;
insert into public.profiles (id, name, role, email, member_type, time_zone)
  select v, k, 'user', 'revenue-items-' || k || '@spec.test', case k when 's' then 'student' else 'parent' end, 'Asia/Seoul' from fx
  on conflict (id) do nothing;

create function pg_temp.mk_order(p_id text, p_list integer, p_amount integer) returns void
language plpgsql as $$
begin
  insert into public.orders (id, user_id, parent_profile_id, student_profile_id, status, approval_status, responded_at,
    list_amount, discount_amount, amount, customer_email, paid_at)
  select p_id, p.v, p.v, s.v, 'paid', 'approved', now(), p_list, p_list - p_amount, p_amount, 'x@t.local', now()
    from pg_temp.fx s, pg_temp.fx p where s.k = 's' and p.k = 'p';
end $$;

create function pg_temp.mk_item(p_order text, p_name text, p_list integer, p_price integer) returns void
language sql as $$
  insert into public.order_items (order_id, name, list_price, price, quantity, service_key)
  values (p_order, p_name, p_list, p_price, 1, 'goal');
$$;

-- 줄마다 "이름:정상가/할인금액/판매가"
create function pg_temp.lines(p_order text) returns text
language sql as $$
  select string_agg(item_name || ':' || list_amount || '/' || discount_amount || '/' || paid_amount, ' ' order by order_item_id)
    from public.admin_revenue_items where order_id = p_order
$$;

-- 상품 자체 할인만 있는 주문. 할인은 그 줄에 남는다.
select pg_temp.mk_order('rvi-own', 40000, 34000);
select pg_temp.mk_item('rvi-own', 'a', 30000, 24000);
select pg_temp.mk_item('rvi-own', 'b', 10000, 10000);
select pg_temp.expect_text('상품 자체 할인은 그 줄에 남는다',
  pg_temp.lines('rvi-own'), 'a:30000/6000/24000 b:10000/0/10000');

-- 상품 자체 할인 20000(a)과 쿠폰 10000. 쿠폰만 100000:50000 으로 나누고 쿠폰 몫은 원 미만을 버린다.
select pg_temp.mk_order('rvi-coupon', 150000, 120000);
select pg_temp.mk_item('rvi-coupon', 'a', 100000, 80000);
select pg_temp.mk_item('rvi-coupon', 'b', 50000, 50000);
select pg_temp.expect_text('쿠폰 할인만 개별 정가 비율로 나누고 원 미만을 버린다',
  pg_temp.lines('rvi-coupon'), 'a:100000/26666/73334 b:50000/3333/46667');

-- 패키지 줄의 개별 정가는 구성 개별 정가의 합(60000)이다. 쿠폰 8000 은 60000:25000 으로 나눈다.
select pg_temp.mk_order('rvi-package', 65000, 52000);
select pg_temp.mk_item('rvi-package', 'pkg', 40000, 40000);
update public.order_items
   set entitlement_snapshot = '{"components":[{"program_key":"x","list_price":30000},{"program_key":"y","list_price":30000}]}'::jsonb
 where order_id = 'rvi-package';
select pg_temp.mk_item('rvi-package', 'one', 25000, 20000);
select pg_temp.expect_text('패키지 줄은 구성 개별 정가 합으로 나눈다',
  pg_temp.lines('rvi-package'), 'pkg:40000/5647/34353 one:25000/7352/17648');

-- 환불 처리 대장 줄의 서비스. 매출 화면의 환불 카드를 서비스 탭으로 거르는 값이다(REV-01#6.7).
-- 온라인 신청은 그 신청의 상품 줄, 수동처리는 매출 상세처럼 주문의 첫 줄을 따른다.
select pg_temp.mk_order('rvi-ledger', 30000, 30000);
select pg_temp.mk_item('rvi-ledger', 'first', 10000, 10000);
select pg_temp.mk_item('rvi-ledger', 'second', 20000, 20000);
update public.order_items set service_key = 'mentor' where order_id = 'rvi-ledger' and name = 'second';
set local session_replication_role = replica;
insert into public.refund_requests (user_id, order_id, order_item_id, amount, status, student_profile_id, parent_profile_id,
  requested_by, approval_status, approval_responded_at, completed_at, refund_method)
select p.v, 'rvi-ledger', (select id from public.order_items where order_id = 'rvi-ledger' and name = 'second'), 5000, 'completed',
  s.v, p.v, p.v, 'approved', now(), now(), '카드취소'
  from pg_temp.fx s, pg_temp.fx p where s.k = 's' and p.k = 'p';
insert into public.manual_refunds (order_id, payer_user_id, amount, reason, request_date, refund_kind, refund_method,
  status, window_key, request_fingerprint, cash_pending_at)
select 'rvi-ledger', v, 3000, 'rvi-spec', current_date, 'general', '카드취소', 'cash_pending', gen_random_uuid(), 'fp-rvi', now()
  from pg_temp.fx where k = 'p';
set local session_replication_role = origin;
select pg_temp.expect_text('대장 줄은 상품 줄의 서비스를 싣는다',
  (select string_agg(source || ':' || service_key, ' ' order by source) from public.admin_refund_ledger where order_id = 'rvi-ledger'),
  'manual:goal request:mentor');

rollback;
