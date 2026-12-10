-- =====================================================================
-- 학생 본인 결제 SQL 스펙: 주문 생성의 나이 확인, 주문 모양 제약, 결제 claim, 이용권 부여, 환불 즉시 승인, 동의만 함 폐지
-- 근거: decisions.md parent-student-payment (1)-2, (2)-1, (2)-5, (2)-6
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/security-student-self-purchase.spec.sql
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

create temp table fx (k text primary key, v uuid);
insert into fx values ('parent', pg_temp.mk_user('parent@self-spec.test', 'parent', 'Europe/Paris'));
insert into fx values ('student', pg_temp.mk_user('student@self-spec.test', 'student', 'America/New_York'));
insert into fx values ('kid', pg_temp.mk_user('kid@self-spec.test', 'student', 'Asia/Seoul'));
insert into fx values ('nobirth', pg_temp.mk_user('nobirth@self-spec.test', 'student', 'Asia/Seoul'));
update public.profiles set birth_date = '2000-01-01' where id = (select v from fx where k = 'student');
update public.profiles set birth_date = public.fn_local_date(now(), 'Asia/Seoul') - 3650 where id = (select v from fx where k = 'kid');

insert into public.programs (program_key, name) values ('sf-target', 'sf-target') on conflict (program_key) do nothing;
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months)
values ('zf', 'spec', 'goal-1m', 'sf-goal-1m', 'sf-target', 25000, 25000, 1);
insert into public.program_access (id, program_key) select v, 'sf-target' from fx where k = 'student' on conflict do nothing;

-- 학부모 없이 요청한다(서버 route 의 selfPurchase 와 같은 호출).
create function pg_temp.request_self(p_order_id text, p_key text, p_quantity integer default 1) returns text
language plpgsql as $$
declare
  v_items jsonb;
begin
  select jsonb_build_array(jsonb_build_object(
           'product_id', p.id, 'product_slug', p.slug, 'service_key', p.service_key, 'name', p.name,
           'list_price', 25000, 'price', 25000, 'quantity', p_quantity))
    into v_items
    from public.products p where p.slug = 'sf-goal-1m';
  perform public.fn_request_enrollment(
    p_order_id, (select v from fx where k = p_key), null, 'spec@test.local', p_order_id, v_items, 25000, 25000);
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- 1) 만 14세 이상 학생의 본인 주문: 학부모 없음, 결제자는 학생, 만들자마자 승인.
select pg_temp.expect_text('본인 주문 생성', pg_temp.request_self('sf-order-1', 'student'), 'ok');
select pg_temp.expect_text(
  '본인 주문의 모양',
  (select approval_method || '/' || approval_status || '/' || status || '/' || (parent_profile_id is null)::text
          || '/' || (user_id = student_profile_id)::text || '/' || (responded_at is not null)::text
     from public.orders where id = 'sf-order-1'),
  'self/approved/pending/true/true/true'
);

-- 2) 만 14세 미만과 생년월일 없는 학생은 막고 주문을 남기지 않는다(WC044). 상품 검증은 요청과 같다(WC068).
select pg_temp.expect_text('만 14세 미만', pg_temp.request_self('sf-order-kid', 'kid'), 'WC044');
select pg_temp.expect_text('생년월일 없음', pg_temp.request_self('sf-order-nb', 'nobirth'), 'WC044');
select pg_temp.expect_text('막힌 주문은 없다', (select count(*)::text from public.orders where id in ('sf-order-kid', 'sf-order-nb')), '0');
select pg_temp.expect_text('이용권 상품의 수량 2', pg_temp.request_self('sf-order-q', 'student', 2), 'WC068');

-- 3) 제약: 본인 주문의 결제자는 학생뿐이고 학부모를 붙일 수 없다.
select pg_temp.expect_text('결제자를 남으로', pg_temp.state_of(format($f$update public.orders set user_id = %L where id = 'sf-order-1'$f$, (select v from fx where k = 'parent'))), '23514');
select pg_temp.expect_text('학부모를 붙임', pg_temp.state_of(format($f$update public.orders set parent_profile_id = %L where id = 'sf-order-1'$f$, (select v from fx where k = 'parent'))), '23514');

-- 4) 결제 claim 은 학생만.
select pg_temp.expect_text('남의 claim', public.fn_claim_order_payment('sf-order-1', (select v from fx where k = 'parent')) ->> 'reason', 'payer_mismatch');
select pg_temp.expect_text('학생의 claim', public.fn_claim_order_payment('sf-order-1', (select v from fx where k = 'student')) ->> 'ok', 'true');

-- 5) 부여: 학생이 결제자이자 이용자다.
update public.orders set status = 'paid', paid_at = now(), raw = '{}'::jsonb where id = 'sf-order-1';
select pg_temp.expect_text(
  '본인 결제 부여',
  public.fn_grant_program_access_for_order('sf-order-1', (select v from fx where k = 'student'), now()) ->> 'ok',
  'true'
);

-- 6) 환불: 나중에 학부모가 연결돼도 학생 신청은 즉시 승인이다.
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ((select v from fx where k = 'parent'), (select v from fx where k = 'student'), 'approved', now());
select pg_temp.as_user((select v from fx where k = 'parent'));
select pg_temp.expect_text('학부모는 본인 주문의 환불을 신청할 수 없다', pg_temp.state_of($$select public.fn_request_refund('sf-order-1', '변심')$$), 'WC005');
select pg_temp.as_user((select v from fx where k = 'student'));
select pg_temp.expect_text('학생 환불 신청', pg_temp.state_of($$select public.fn_request_refund('sf-order-1', '변심')$$), 'ok');
select pg_temp.expect_text(
  '즉시 승인, 학부모 없음',
  (select approval_status || '/' || (approval_responded_at is not null)::text || '/' || (parent_profile_id is null)::text
     from public.refund_requests where order_id = 'sf-order-1'),
  'approved/true/true'
);

-- 7) 가상계좌 본인 주문: 즉시 승인이라 환불계좌가 필요하다(WC058).
select pg_temp.expect_text('두 번째 본인 주문', pg_temp.request_self('sf-order-2', 'student'), 'ok');
update public.orders set status = 'paid', paid_at = now(), raw = '{"virtualAccount": {"bank": "신한"}}'::jsonb where id = 'sf-order-2';
select public.fn_grant_program_access_for_order('sf-order-2', (select v from fx where k = 'student'), now());
select pg_temp.expect_text('계좌 없는 가상계좌 환불', pg_temp.state_of($$select public.fn_request_refund('sf-order-2', '변심')$$), 'WC058');
select pg_temp.expect_text('계좌 있는 가상계좌 환불', pg_temp.state_of($$select public.fn_request_refund('sf-order-2', '변심', '신한', '110123456789', '김학생')$$), 'ok');

-- 8) 시스템 환불 신청의 계좌: 학부모가 없는 주문도 학생이 넣고, 본인 명의로 남는다.
update public.refund_requests
   set created_by_system = true, status = 'approved', refund_bank = null, refund_account = null, refund_holder = null
 where order_id = 'sf-order-2';
select pg_temp.expect_text(
  '시스템 신청에 계좌 입력',
  pg_temp.state_of(format($f$select public.fn_set_system_refund_account(%s, '신한', '110123456789', '김학생')$f$, (select id from public.refund_requests where order_id = 'sf-order-2'))),
  'ok'
);
select pg_temp.expect_text('학생 명의 계좌', (select account_parent_named::text from public.refund_requests where order_id = 'sf-order-2'), 'false');

-- 8-1) 남의 본인 주문에는 환불 신청도 환불계좌 입력도 못 한다.
select pg_temp.as_user((select v from fx where k = 'kid'));
select pg_temp.expect_text(
  '다른 학생의 환불 신청',
  pg_temp.state_of($$select public.fn_request_refund('sf-order-2', '변심', '신한', '999999999', '남')$$),
  'WC005'
);
select pg_temp.expect_text(
  '다른 학생의 환불계좌 입력',
  pg_temp.state_of(format($f$select public.fn_set_system_refund_account(%s, '신한', '999999999', '남')$f$, (select id from public.refund_requests where order_id = 'sf-order-2'))),
  'WC027'
);
select pg_temp.expect_text('계좌는 그대로', (select refund_account from public.refund_requests where order_id = 'sf-order-2'), '110123456789');

-- 9) 동의만 함은 닫혔다(WC162).
select pg_temp.as_user((select v from fx where k = 'parent'));
select pg_temp.expect_text('새 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sf-order-1')$$), 'WC162');

rollback;
