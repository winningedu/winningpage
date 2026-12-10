-- =====================================================================
-- 테스트 결제 격리 SQL 스펙: 설정 test_payments_sandbox 가 켜진 곳에서 테스트 키 주문은 이용권도 매출도 만들지 않는다
-- 근거: 소유자 결정 2026-12-10(실제 결제 전 이용권 금지), 2026-12-11(매출과 정산에도 안 나오게)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/test-payment-sandbox.spec.sql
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

create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.state_of(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;

create function pg_temp.mk_user(p_email text, p_member_type text, p_tz text) returns uuid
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
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, 'user', p_member_type, p_email, p_tz)
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type, name = excluded.name, time_zone = excluded.time_zone;
  return v_id;
end $$;

-- 학생 셋(주문마다 한 명씩, 같은 학생의 같은 이용권 중복 구매 검사를 피한다). 모두 만 14세 이상이라 본인 결제가 된다.
create temp table fx (k text primary key, v uuid);
insert into fx values ('s1', pg_temp.mk_user('s1@sandbox-spec.test', 'student', 'Asia/Seoul'));
insert into fx values ('s2', pg_temp.mk_user('s2@sandbox-spec.test', 'student', 'Asia/Seoul'));
insert into fx values ('s3', pg_temp.mk_user('s3@sandbox-spec.test', 'student', 'Asia/Seoul'));
update public.profiles set birth_date = '2000-01-01' where id in (select v from fx);

insert into public.programs (program_key, name) values ('sb-target', 'sb-target') on conflict (program_key) do nothing;
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months)
values ('zb', 'spec', 'goal-1m', 'sb-goal-1m', 'sb-target', 25000, 25000, 1);
insert into public.program_access (id, program_key) select v, 'sb-target' from fx on conflict do nothing;

-- 본인 주문을 만들고 결제 claim 까지 한다(서버가 토스 승인 직전에 하는 일).
create function pg_temp.mk_order(p_order_id text, p_key text) returns void
language plpgsql as $$
declare
  v_items jsonb;
begin
  select jsonb_build_array(jsonb_build_object(
           'product_id', p.id, 'product_slug', p.slug, 'service_key', p.service_key, 'name', p.name,
           'list_price', 25000, 'price', 25000, 'quantity', 1))
    into v_items
    from public.products p where p.slug = 'sb-goal-1m';
  perform public.fn_request_enrollment(
    p_order_id, (select v from fx where k = p_key), null, 'spec@test.local', p_order_id, v_items, 25000, 25000);
  perform public.fn_claim_order_payment(p_order_id, (select v from fx where k = p_key));
end $$;

-- 서버의 확정 호출(confirm-payment)과 같은 RPC. p_test 는 서버가 시크릿 키 접두어로 정한 값이다.
create function pg_temp.finalize(p_order_id text, p_test boolean) returns jsonb
language plpgsql as $$
begin
  return public.fn_finalize_paid_order(
    p_order_id, 'paid', 'pk-' || p_order_id, '카드', now(), '{}'::jsonb,
    25000, true, true, p_test);
end $$;

create function pg_temp.grants_of(p_order_id text) returns text
language sql as $$
  select count(*)::text from public.program_access_grants where order_id = p_order_id and revoked_at is null
$$;

create function pg_temp.items_of(p_order_id text) returns text
language sql as $$
  select count(*)::text from public.admin_revenue_items where order_id = p_order_id
$$;

-- 정산 일자별 합계의 결제액 총합. 이미 있는 데이터와 섞이지 않게 차이만 본다.
create function pg_temp.settled_paid() returns numeric
language sql as $$
  select coalesce(sum(paid_amount), 0) from public.fn_settlement_days('Asia/Seoul', null, null)
$$;

-- 1) 설정 행이 없으면 꺼짐이다. 설정 행은 마이그레이션이 아니라 supabase/data/20261210212500_test_payment_sandbox.sql 이 만든다.
select pg_temp.expect_text('행 없음: 표시된 주문도 보류하지 않는다', public.fn_test_payment_held(true)::text, 'false');
insert into public.app_settings (key, value) values ('test_payments_sandbox', 'false'::jsonb)
on conflict (key) do nothing;
select pg_temp.expect_text('설정 기본값', (select value::text from public.app_settings where key = 'test_payments_sandbox'), 'false');
select pg_temp.expect_text('꺼짐: 표시된 주문도 보류하지 않는다', public.fn_test_payment_held(true)::text, 'false');

-- 2) 설정이 꺼져 있으면 테스트 키 주문도 지금처럼 이용권을 주고 매출에 잡힌다.
create temp table base (k text primary key, v numeric);
insert into base values ('settled', pg_temp.settled_paid());
select pg_temp.mk_order('sb-o1', 's1');
select pg_temp.expect_text('꺼짐: 확정', pg_temp.finalize('sb-o1', true) ->> 'ok', 'true');
select pg_temp.expect_text('꺼짐: 표시', (select is_test_payment::text from public.orders where id = 'sb-o1'), 'true');
select pg_temp.expect_text('꺼짐: 이용권 부여', pg_temp.grants_of('sb-o1'), '1');
select pg_temp.expect_text('꺼짐: 매출 상세에 있다', pg_temp.items_of('sb-o1'), '1');
select pg_temp.expect_text('꺼짐: 정산에 25000 늘어난다', (pg_temp.settled_paid() - (select v from base where k = 'settled'))::text, '25000');

-- 3) 설정이 켜지면 테스트 키 주문은 이용권을 주지 않는다. 주문은 paid 로 남고 부여 결과는 보류로 돌아온다.
update public.app_settings set value = 'true'::jsonb where key = 'test_payments_sandbox';
select pg_temp.mk_order('sb-o2', 's2');
create temp table held (k text primary key, v jsonb);
insert into held values ('o2', pg_temp.finalize('sb-o2', true));
select pg_temp.expect_text('켜짐: 확정은 성공', (select v ->> 'ok' from held where k = 'o2'), 'true');
select pg_temp.expect_text('켜짐: 주문은 paid', (select status from public.orders where id = 'sb-o2'), 'paid');
select pg_temp.expect_text('켜짐: 부여 결과는 ok 이고 비어 있다', (select (v -> 'access' ->> 'ok') || '/' || jsonb_array_length(v -> 'access' -> 'granted') from held where k = 'o2'), 'true/0');
select pg_temp.expect_text('켜짐: 보류 사유', (select v -> 'access' -> 'skipped' -> 0 ->> 'reason' from held where k = 'o2'), 'test_payment_held');
select pg_temp.expect_text('켜짐: 이용권 없음', pg_temp.grants_of('sb-o2'), '0');
select pg_temp.expect_text('켜짐: 매출 상세에 없다', pg_temp.items_of('sb-o2'), '0');
-- 설정을 켜기 전에 들어온 테스트 주문(sb-o1)도 같은 규칙으로 매출에서 빠진다(이용권은 그대로, 되돌리지 않는다).
select pg_temp.expect_text('켜짐: 앞선 테스트 주문도 매출에서 빠진다', pg_temp.items_of('sb-o1'), '0');
select pg_temp.expect_text('켜짐: 앞선 테스트 주문의 이용권은 그대로', pg_temp.grants_of('sb-o1'), '1');
select pg_temp.expect_text('켜짐: 정산에 테스트 주문이 없다', (pg_temp.settled_paid() - (select v from base where k = 'settled'))::text, '0');

-- 4) 설정이 켜져 있어도 테스트 키가 아닌 주문은 이용권을 주고 매출에 잡힌다.
select pg_temp.mk_order('sb-o3', 's3');
select pg_temp.expect_text('켜짐, 라이브 키: 확정', pg_temp.finalize('sb-o3', false) ->> 'ok', 'true');
select pg_temp.expect_text('켜짐, 라이브 키: 표시 없음', (select is_test_payment::text from public.orders where id = 'sb-o3'), 'false');
select pg_temp.expect_text('켜짐, 라이브 키: 이용권 부여', pg_temp.grants_of('sb-o3'), '1');
select pg_temp.expect_text('켜짐, 라이브 키: 매출 상세에 있다', pg_temp.items_of('sb-o3'), '1');
select pg_temp.expect_text('켜짐, 라이브 키: 정산에 25000', (pg_temp.settled_paid() - (select v from base where k = 'settled'))::text, '25000');

-- 5) 보류 주문의 환불: 부여가 없어도 견적, 신청, 회수가 실패하지 않는다.
select pg_temp.expect_text('보류 주문의 환불 견적', pg_temp.state_of($$select * from public.fn_refund_quote('sb-o2')$$), 'ok');
select pg_temp.expect_text(
  '보류 주문의 회수',
  public.fn_revoke_program_access_for_order('sb-o2', (select v from fx where k = 's2')) ->> 'ok',
  'true'
);
select pg_temp.as_user((select v from fx where k = 's2'));
select pg_temp.expect_text('보류 주문의 환불 신청', pg_temp.state_of($$select public.fn_request_refund('sb-o2', '변심')$$), 'ok');

-- 6) 환불 처리 대장과 정산: 보류 주문의 환불은 대장과 정산에 올라오지 않고, 일반 주문의 환불은 올라온다.
create temp table ledger_base (k text primary key, v numeric);
insert into ledger_base values ('refund', (select coalesce(sum(refund_amount), 0) from public.fn_settlement_days('Asia/Seoul', null, null)));
-- 환불 완료는 fn_complete_refund 로만 된다(트리거). 스펙은 트리거를 잠시 끄고 완료 줄만 만든다.
set local session_replication_role = replica;
update public.refund_requests set status = 'completed', completed_at = now(), amount = 25000, refund_method = '카드취소' where order_id = 'sb-o2';
insert into public.refund_requests (user_id, order_id, order_item_id, amount, status, student_profile_id, parent_profile_id,
  requested_by, approval_status, approval_responded_at, completed_at, refund_method)
values ((select v from fx where k = 's3'), 'sb-o3', (select id from public.order_items where order_id = 'sb-o3'), 25000, 'completed',
  (select v from fx where k = 's3'), null, (select v from fx where k = 's3'), 'approved', now(), now(), '카드취소');
set local session_replication_role = origin;
select pg_temp.expect_text('대장에 보류 주문 환불 없음', (select count(*)::text from public.admin_refund_ledger where order_id = 'sb-o2'), '0');
select pg_temp.expect_text('대장에 일반 주문 환불 있음', (select count(*)::text from public.admin_refund_ledger where order_id = 'sb-o3'), '1');
select pg_temp.expect_text(
  '정산 환불액은 일반 주문 몫만 늘어난다',
  ((select coalesce(sum(refund_amount), 0) from public.fn_settlement_days('Asia/Seoul', null, null)) - (select v from ledger_base where k = 'refund'))::text,
  '25000'
);

-- 6-1) 본사 추이의 결제 주문 수도 보류 주문을 뺀다(켜짐: 일반 주문 sb-o3 하나, 꺼짐: 세 주문 모두).
create function pg_temp.trend_paid() returns bigint
language sql as $$
  select coalesce(sum(paid_orders), 0)::bigint
    from public.fn_hq_trend_buckets(current_date - 2, current_date + 2, 'day', 'calendar', true, 'Asia/Seoul')
$$;
insert into base values ('trend_on', pg_temp.trend_paid());

-- 7) 설정을 다시 끄면 보류 주문은 지금처럼 매출에 잡히고 부여 함수는 이용권을 준다(기존 동작).
update public.app_settings set value = 'false'::jsonb where key = 'test_payments_sandbox';
select pg_temp.expect_text('꺼짐으로 되돌림: 매출 상세에 다시 있다', pg_temp.items_of('sb-o2'), '1');
select pg_temp.expect_text('꺼짐으로 되돌림: 추이의 결제 주문 수가 보류 주문만큼 늘어난다', (pg_temp.trend_paid() - (select v from base where k = 'trend_on'))::text, '2');
select pg_temp.expect_text('꺼짐으로 되돌림: 대장에도 다시 있다', (select count(*)::text from public.admin_refund_ledger where order_id = 'sb-o2'), '1');
select pg_temp.expect_text('꺼짐으로 되돌림: 부여 함수는 이용권을 준다', public.fn_grant_program_access_for_order('sb-o2', (select v from fx where k = 's2'), now()) -> 'granted' ->> 0, 'sb-target');

-- 8) 이미 쌓인 테스트 결제 표시(데이터 SQL 의 백필과 같은 식): 토스 공용 테스트 상점 아이디가 raw 최상위에 있는 주문.
update public.orders set raw = '{"mId": "tvivarepublica"}'::jsonb where id = 'sb-o3';
update public.orders set is_test_payment = true where raw ->> 'mId' = 'tvivarepublica' and not is_test_payment;
select pg_temp.expect_text('백필 대상', (select is_test_payment::text from public.orders where id = 'sb-o3'), 'true');

rollback;
