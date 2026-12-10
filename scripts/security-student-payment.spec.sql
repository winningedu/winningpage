-- =====================================================================
-- 학생 결제 SQL 스펙: fn_consent_enrollment, orders 결제자 제약, 권한 부여와 회수의 결제자 확인, 결제자 시간대
-- 근거: callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가)~(마)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/security-student-payment.spec.sql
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
insert into fx values ('parent', pg_temp.mk_user('parent@pay-spec.test', 'parent', 'Europe/Paris'));
insert into fx values ('student', pg_temp.mk_user('student@pay-spec.test', 'student', 'America/New_York'));
insert into fx values ('other', pg_temp.mk_user('other@pay-spec.test', 'parent', 'Europe/Paris'));
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ((select v from fx where k = 'parent'), (select v from fx where k = 'student'), 'approved', now());
-- 학생은 만 14세 이상이다(동의만 함 주문의 나이 확인, fn_student_can_pay_alone).
update public.profiles set birth_date = '2000-01-01' where id = (select v from fx where k = 'student');

insert into public.programs (program_key, name) values ('sp-target', 'sp-target') on conflict (program_key) do nothing;
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months)
values ('zt', 'spec', 'goal-1m', 'sp-goal-1m', 'sp-target', 25000, 25000, 1);
insert into public.program_access (id, program_key) select v, 'sp-target' from fx where k = 'student' on conflict do nothing;

-- 학생이 요청한 주문 두 건(학부모가 user_id 인 기존 모양).
create function pg_temp.mk_request(p_order_id text) returns void
language plpgsql as $$
declare
  v_parent uuid := (select v from fx where k = 'parent');
  v_student uuid := (select v from fx where k = 'student');
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    student_profile_id, parent_profile_id
  ) values (
    p_order_id, v_parent, 'pending', p_order_id, 25000, 0, 25000, 'spec@test.local', v_student, v_parent
  );
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  select p_order_id, p.slug, p.service_key, p.name, 25000, 25000, 1, p.id
    from public.products p where p.slug = 'sp-goal-1m';
end $$;

select pg_temp.mk_request('sp-order-1');
select pg_temp.mk_request('sp-order-2');

-- 1) 기존 모양 주문은 학부모 결제다.
select pg_temp.expect_text('기본 승인 방식', (select approval_method from public.orders where id = 'sp-order-1'), 'parent_pays');

-- 2) 학부모가 아닌 사람은 동의할 수 없다(WC022).
select pg_temp.as_user((select v from fx where k = 'other'));
select pg_temp.expect_text('학부모 아닌 사람의 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sp-order-1')$$), 'WC022');

-- 3) 학부모의 동의: 승인, 방식, 동의자, 동의 시각을 남기고 결제자(user_id)를 학생으로 바꾼다. 금액과 쿠폰은 그대로다.
select pg_temp.as_user((select v from fx where k = 'parent'));
select public.fn_consent_enrollment('sp-order-1');
select pg_temp.expect_text('동의 뒤 승인 상태', (select approval_status from public.orders where id = 'sp-order-1'), 'approved');
select pg_temp.expect_text('동의 뒤 승인 방식', (select approval_method from public.orders where id = 'sp-order-1'), 'consent_only');
select pg_temp.expect_text('동의한 학부모', (select (consented_by = (select v from fx where k = 'parent'))::text from public.orders where id = 'sp-order-1'), 'true');
select pg_temp.expect_text('동의 시각', (select (consented_at is not null)::text from public.orders where id = 'sp-order-1'), 'true');
select pg_temp.expect_text('결제자는 학생', (select (user_id = student_profile_id)::text from public.orders where id = 'sp-order-1'), 'true');
select pg_temp.expect_text('금액은 그대로', (select amount::text from public.orders where id = 'sp-order-1'), '25000');

-- 4) 같은 주문에 다시 동의할 수 없다(WC023).
select pg_temp.expect_text('두 번째 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sp-order-1')$$), 'WC023');

-- 5) 동의 뒤에도 학부모는 반려할 수 있다.
select public.fn_respond_enrollment('sp-order-1', false, '마음이 바뀜');
select pg_temp.expect_text('동의 뒤 반려', (select approval_status from public.orders where id = 'sp-order-1'), 'rejected');

-- 6) 연결이 해제됐으면 동의할 수 없다(WC042).
update public.parent_child_links set status = 'rejected' where parent_id = (select v from fx where k = 'parent');
select pg_temp.expect_text('연결 해제 뒤 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sp-order-2')$$), 'WC042');
update public.parent_child_links set status = 'approved' where parent_id = (select v from fx where k = 'parent');

-- 7) 결제자 제약: 동의만 함이 아닌 주문의 user_id 를 학생으로 바꿀 수 없다.
select pg_temp.expect_text('학부모 결제 주문의 학생 user_id', pg_temp.state_of($$update public.orders set user_id = student_profile_id where id = 'sp-order-2'$$), '23514');

-- 8) 학생 결제: 동의한 주문을 학생이 결제자로 부여한다. 하루 경계는 결제한 사람(학생)의 시간대다.
select public.fn_consent_enrollment('sp-order-2');
update public.orders set status = 'paid', paid_at = '2026-12-07T01:00:00Z' where id = 'sp-order-2';
select pg_temp.expect_text(
  '학부모를 결제자로 넣으면 막힌다',
  pg_temp.state_of(format($f$select public.fn_grant_program_access_for_order('sp-order-2', %L, '2026-12-07T01:00:00Z')$f$, (select v from fx where k = 'parent'))),
  'WC011'
);
select pg_temp.expect_text(
  '학생 결제자 부여',
  (public.fn_grant_program_access_for_order('sp-order-2', (select v from fx where k = 'student'), '2026-12-07T01:00:00Z') ->> 'ok'),
  'true'
);
-- 학생 시간대(America/New_York)에서 2026-12-07T01:00Z 는 12월 6일 저녁이라 이용 시작은 그 지역 12월 6일 자정이다.
select pg_temp.expect_text(
  '결제한 사람 시간대의 하루 경계',
  (select (starts_at = public.fn_day_start('2026-12-06'::date, 'America/New_York'))::text
     from public.program_access_grants where order_id = 'sp-order-2'),
  'true'
);

-- 8-1) 환불 산정도 결제자(orders.user_id, 학생)의 시간대로 이용 기간을 센다. 학부모 time_zone 이 아니라 학생 time_zone 을 읽어도 산정이 끝난다.
select pg_temp.expect_text(
  '학생 결제 주문의 환불 산정',
  pg_temp.state_of($$select * from public.fn_refund_quote('sp-order-2')$$),
  'ok'
);

-- 9) 회수도 학생 결제자를 받는다.
select pg_temp.expect_text(
  '학생 결제자 회수',
  (public.fn_revoke_program_access_for_order('sp-order-2', (select v from fx where k = 'student')) ->> 'ok'),
  'true'
);

-- 10) 결제 시작 표시: 학생이 결제를 시작하면 학부모는 반려할 수 없다(WC060). 표시는 server 전용 RPC 가 남기고 지운다.
select pg_temp.mk_request('sp-order-3');
select pg_temp.mk_request('sp-order-4');
select pg_temp.as_user((select v from fx where k = 'parent'));
select public.fn_consent_enrollment('sp-order-3');
select public.fn_consent_enrollment('sp-order-4');

create temp table started (k text primary key, ts timestamptz);
insert into started
select 'sp-order-3', (public.fn_claim_order_payment('sp-order-3', (select v from fx where k = 'student')) ->> 'started_at')::timestamptz;
select pg_temp.expect_text('결제 시작 표시가 남는다', (select (payment_started_at = (select ts from started where k = 'sp-order-3'))::text from public.orders where id = 'sp-order-3'), 'true');
select pg_temp.expect_text(
  '결제자가 아닌 사람의 claim',
  (public.fn_claim_order_payment('sp-order-3', (select v from fx where k = 'parent')) ->> 'reason'),
  'payer_mismatch'
);
select pg_temp.expect_text('결제 중인 주문의 반려', pg_temp.state_of($$select public.fn_respond_enrollment('sp-order-3', false, '마음이 바뀜')$$), 'WC060');
select public.fn_release_order_payment('sp-order-3', now() - interval '1 day');
select pg_temp.expect_text('다른 시각으로 지우면 표시가 남는다', (select (payment_started_at is not null)::text from public.orders where id = 'sp-order-3'), 'true');
select public.fn_release_order_payment('sp-order-3', (select ts from started where k = 'sp-order-3'));
select pg_temp.expect_text('자기 시각으로 지우면 표시가 없다', (select (payment_started_at is null)::text from public.orders where id = 'sp-order-3'), 'true');
select public.fn_respond_enrollment('sp-order-3', false, '마음이 바뀜');
select pg_temp.expect_text('표시를 지운 뒤 반려', (select approval_status from public.orders where id = 'sp-order-3'), 'rejected');
select pg_temp.expect_text(
  '반려된 주문의 claim',
  (public.fn_claim_order_payment('sp-order-3', (select v from fx where k = 'student')) ->> 'reason'),
  'not_approved'
);

-- 서버가 죽어 못 지운 표시(5분 초과)는 반려를 막지 못한다.
select public.fn_claim_order_payment('sp-order-4', (select v from fx where k = 'student'));
update public.orders set payment_started_at = now() - interval '6 minutes' where id = 'sp-order-4';
select public.fn_respond_enrollment('sp-order-4', false, '마음이 바뀜');
select pg_temp.expect_text('오래된 표시는 반려를 막지 않는다', (select approval_status from public.orders where id = 'sp-order-4'), 'rejected');

-- 10-1) 결제 중인 주문은 학부모가 상품을 바꿔 대체할 수 없다(WC060). 표시가 5분을 넘었으면 막지 않는다.
select pg_temp.mk_request('sp-order-5');
select pg_temp.mk_request('sp-order-6');
select pg_temp.expect_text('대체 전 상태', (select approval_status from public.orders where id = 'sp-order-5'), 'requested');
update public.orders set payment_started_at = now() where id = 'sp-order-5';
select pg_temp.expect_text(
  '결제 중인 주문의 상품 변경',
  pg_temp.state_of(format($f$select * from public.fn_parent_create_enrollment('sp-order-5', '[{"product_id": "%s"}]'::jsonb)$f$, (select id from public.products where slug = 'sp-goal-1m'))),
  'WC060'
);
select pg_temp.expect_text('막힌 주문은 대체되지 않는다', (select approval_status from public.orders where id = 'sp-order-5'), 'requested');
update public.orders set payment_started_at = now() - interval '6 minutes' where id = 'sp-order-6';
select pg_temp.expect_text(
  '오래된 표시는 상품 변경을 막지 않는다',
  (pg_temp.state_of(format($f$select * from public.fn_parent_create_enrollment('sp-order-6', '[{"product_id": "%s"}]'::jsonb)$f$, (select id from public.products where slug = 'sp-goal-1m'))) <> 'WC060')::text,
  'true'
);

-- 10-2) 학생이 결제한 가상계좌 주문의 환불: 학생 명의 계좌가 없으면 학부모 명의 계좌 신청으로 표시한다(WC131 은 그 밖의 주문).
select pg_temp.mk_request('sp-order-7');
select pg_temp.mk_request('sp-order-8');
select pg_temp.as_user((select v from fx where k = 'parent'));
select public.fn_consent_enrollment('sp-order-7');
select public.fn_consent_enrollment('sp-order-8');
update public.orders set status = 'paid', paid_at = '2026-12-07T01:00:00Z', raw = '{"virtualAccount": {"bank": "신한"}}'::jsonb where id = 'sp-order-7';
update public.orders set status = 'paid', paid_at = '2026-12-07T01:00:00Z', raw = '{}'::jsonb where id = 'sp-order-8';
select public.fn_grant_program_access_for_order('sp-order-7', (select v from fx where k = 'student'), '2026-12-07T01:00:00Z');
select public.fn_grant_program_access_for_order('sp-order-8', (select v from fx where k = 'student'), '2026-12-07T01:00:00Z');

select pg_temp.as_user((select v from fx where k = 'student'));
create temp table parent_named (k text primary key, id bigint);
insert into parent_named select 'sp-order-7', (public.fn_request_refund('sp-order-7', '변심', null, null, null, null, true)).id;
select pg_temp.expect_text('표시한 신청', (select account_parent_named::text from public.refund_requests where id = (select id from parent_named where k = 'sp-order-7')), 'true');
select pg_temp.expect_text('학생 신청은 학부모 승인을 기다린다', (select approval_status from public.refund_requests where id = (select id from parent_named where k = 'sp-order-7')), 'requested');
select pg_temp.expect_text(
  '가상계좌가 아닌 주문의 표시',
  pg_temp.state_of($$select public.fn_request_refund('sp-order-8', '변심', null, null, null, null, true)$$),
  'WC131'
);
select pg_temp.expect_text(
  '표시 없는 신청의 기본값',
  (select (public.fn_request_refund('sp-order-8', '변심')).account_parent_named::text),
  'false'
);

select pg_temp.as_user((select v from fx where k = 'parent'));
select public.fn_respond_refund((select id from parent_named where k = 'sp-order-7'), true, null, '신한', '110123456789', '김학부모');
select pg_temp.expect_text('승인 뒤에도 표시가 남는다', (select account_parent_named::text from public.refund_requests where id = (select id from parent_named where k = 'sp-order-7')), 'true');
select pg_temp.expect_text('승인한 신청의 계좌 예금주', (select refund_holder from public.refund_requests where id = (select id from parent_named where k = 'sp-order-7')), '김학부모');

-- 11) 새 함수는 서버 전용이다(anon, authenticated 실행 불가).
select pg_temp.expect_text(
  'claim 은 authenticated 가 실행할 수 없다',
  has_function_privilege('authenticated', 'public.fn_claim_order_payment(text, uuid)', 'execute')::text,
  'false'
);
select pg_temp.expect_text(
  'release 는 anon 이 실행할 수 없다',
  has_function_privilege('anon', 'public.fn_release_order_payment(text, timestamptz)', 'execute')::text,
  'false'
);

-- 12) 만 14세 확인 fn_student_can_pay_alone: 생일 당일부터 만 14세, 나이는 학생에게 저장된 시간대의 오늘로 센다.
-- 가장 앞선 시간대(Pacific/Kiritimati, UTC+14)와 가장 늦은 시간대(Pacific/Pago_Pago, UTC-11)는 지금 날짜가 항상 다르다.
create function pg_temp.mk_student(p_key text, p_tz text, p_birth timestamp) returns void
language plpgsql as $$
declare
  v_id uuid := pg_temp.mk_user(p_key || '@pay-spec.test', 'student', p_tz);
begin
  update public.profiles set birth_date = p_birth::date where id = v_id;
  insert into fx values (p_key, v_id);
end $$;

select pg_temp.mk_student('age-14-today', 'Pacific/Kiritimati', public.fn_local_date(now(), 'Pacific/Kiritimati') - interval '14 years');
select pg_temp.mk_student('age-14-tomorrow', 'Pacific/Kiritimati', public.fn_local_date(now(), 'Pacific/Kiritimati') - interval '14 years' + interval '1 day');
select pg_temp.mk_student('age-14-yesterday', 'Pacific/Kiritimati', public.fn_local_date(now(), 'Pacific/Kiritimati') - interval '14 years' - interval '1 day');
select pg_temp.mk_student('age-late-zone', 'Pacific/Pago_Pago', public.fn_local_date(now(), 'Pacific/Kiritimati') - interval '14 years');
select pg_temp.mk_student('age-no-birth', 'Asia/Seoul', null);
select pg_temp.mk_student('age-under-10', 'Asia/Seoul', public.fn_local_date(now(), 'Asia/Seoul') - interval '10 years');

select pg_temp.expect_text('만 14세 생일 당일', public.fn_student_can_pay_alone((select v from fx where k = 'age-14-today'))::text, 'true');
select pg_temp.expect_text('만 14세 생일 하루 전', public.fn_student_can_pay_alone((select v from fx where k = 'age-14-tomorrow'))::text, 'false');
select pg_temp.expect_text('만 14세 생일 하루 뒤', public.fn_student_can_pay_alone((select v from fx where k = 'age-14-yesterday'))::text, 'true');
select pg_temp.expect_text('같은 생년월일, 날짜가 늦은 시간대는 아직 만 14세 전', public.fn_student_can_pay_alone((select v from fx where k = 'age-late-zone'))::text, 'false');
select pg_temp.expect_text('생년월일 없음', public.fn_student_can_pay_alone((select v from fx where k = 'age-no-birth'))::text, 'false');
select pg_temp.expect_text('만 10세', public.fn_student_can_pay_alone((select v from fx where k = 'age-under-10'))::text, 'false');
select pg_temp.expect_text('없는 프로필', public.fn_student_can_pay_alone(gen_random_uuid())::text, 'false');
select pg_temp.expect_text('프로필 id 가 null', public.fn_student_can_pay_alone(null)::text, 'false');

-- profiles.time_zone 은 NOT NULL 이고 profiles_time_zone_valid 검사가 알 수 없는 시간대를 막으므로 시간대 없음과 알 수 없는 시간대는 테이블에서 만들 수 없다.

-- 서버 전용이다(anon, authenticated 실행 불가, service_role 실행 가능).
select pg_temp.expect_text('만 14세 확인은 authenticated 가 실행할 수 없다', has_function_privilege('authenticated', 'public.fn_student_can_pay_alone(uuid)', 'execute')::text, 'false');
select pg_temp.expect_text('만 14세 확인은 anon 이 실행할 수 없다', has_function_privilege('anon', 'public.fn_student_can_pay_alone(uuid)', 'execute')::text, 'false');
select pg_temp.expect_text('만 14세 확인은 service_role 이 실행할 수 있다', has_function_privilege('service_role', 'public.fn_student_can_pay_alone(uuid)', 'execute')::text, 'true');

-- 13) 동의만 함은 만 14세 미만과 생년월일 없는 학생의 주문에는 막힌다(WC044). 거절하면 주문은 그대로 요청 상태다.
create function pg_temp.mk_kid_request(p_order_id text, p_student_key text) returns void
language plpgsql as $$
declare
  v_parent uuid := (select v from fx where k = 'parent');
  v_student uuid := (select v from fx where k = p_student_key);
begin
  insert into public.parent_child_links (parent_id, student_id, status, responded_at)
  values (v_parent, v_student, 'approved', now())
  on conflict do nothing;
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email,
    student_profile_id, parent_profile_id
  ) values (
    p_order_id, v_parent, 'pending', p_order_id, 25000, 0, 25000, 'spec@test.local', v_student, v_parent
  );
end $$;

select pg_temp.mk_kid_request('sp-order-9', 'age-under-10');
select pg_temp.mk_kid_request('sp-order-10', 'age-no-birth');
select pg_temp.mk_kid_request('sp-order-11', 'age-14-yesterday');
select pg_temp.mk_kid_request('sp-order-12', 'age-14-tomorrow');
select pg_temp.as_user((select v from fx where k = 'parent'));
select pg_temp.expect_text('만 14세 미만 학생 주문의 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sp-order-9')$$), 'WC044');
select pg_temp.expect_text('생년월일 없는 학생 주문의 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sp-order-10')$$), 'WC044');
select pg_temp.expect_text('생일 하루 전 학생 주문의 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sp-order-12')$$), 'WC044');
select pg_temp.expect_text('거절한 주문은 요청 상태 그대로', (select approval_status || '/' || approval_method from public.orders where id = 'sp-order-9'), 'requested/parent_pays');
select pg_temp.expect_text('만 14세 지난 학생 주문의 동의', pg_temp.state_of($$select public.fn_consent_enrollment('sp-order-11')$$), 'ok');
-- 만 14세 미만 학생의 주문도 학부모가 반려하는 길은 그대로 열려 있다.
select public.fn_respond_enrollment('sp-order-9', false, '직접 결제');
select pg_temp.expect_text('만 14세 미만 학생 주문의 반려', (select approval_status from public.orders where id = 'sp-order-9'), 'rejected');

-- ---------------------------------------------------------------------
-- 14. 위닝 가입 완료(complete_signup_profile): 만 14세 미만의 PASS 는 법정대리인(성인)의 것이다.
--     학생 프로필의 생년월일과 성별은 폼 값만 쓰고 PASS 값으로 덮지 않는다(덮으면 성인 생일이 들어가 본인 결제가 열린다).
-- ---------------------------------------------------------------------
insert into public.app_settings (key, value) values ('signup_enabled', 'true'::jsonb)
on conflict (key) do update set value = 'true'::jsonb;
update public.app_settings set value = 'false'::jsonb where key = 'require_tenant_on_signup';

create function pg_temp.mk_guardian_iv(p_rid text) returns void
language plpgsql as $$
begin
  insert into public.identity_verifications (request_id, purpose, status, is_under14, birth_date, gender, mobile,
    verified_at, expires_at)
  values (p_rid, 'under14_guardian', 'verified', false, date '1980-05-06', '1', '01070000001',
    now() - interval '1 minute', now() + interval '1 hour');
end $$;

create function pg_temp.u14_signup_sql(p_email text, p_rid text, p_birth text, p_gender text) returns text
language sql as $$
  select format($f$select public.complete_signup_profile(
    p_name => %1$L, p_username => %1$L, p_phone => '', p_email => %1$L,
    p_region => '서울', p_school_type => '중학교', p_school_name => 'sp-school',
    p_member_type => 'student', p_terms_service_agreed => true, p_privacy_required_agreed => true,
    p_identity_required_agreed => true, p_privacy_optional_agreed => false,
    p_marketing_agreed => false, p_ads_agreed => false, p_guardian_phone => '010-0000-0000',
    p_guardian_consent => true, p_identity_request_id => %2$L, p_birth_date => %3$L::date,
    p_gender => %4$L, p_org_code => '')$f$, p_email, p_rid, p_birth, p_gender)
$$;
grant execute on function pg_temp.u14_signup_sql(text, text, text, text) to authenticated;

insert into fx values ('u14-form', pg_temp.mk_user('sp-u14-form@t.local', null, 'Asia/Seoul'));
insert into fx values ('u14-none', pg_temp.mk_user('sp-u14-none@t.local', null, 'Asia/Seoul'));
select pg_temp.mk_guardian_iv('sp-rid-form');
select pg_temp.mk_guardian_iv('sp-rid-none');

select pg_temp.as_user((select v from fx where k = 'u14-form'));
set local role authenticated;
select pg_temp.u14_signup_sql('sp-u14-form@t.local', 'sp-rid-form', '2018-05-06', '여') as q \gset
:q ;
reset role;
select pg_temp.expect_text('만 14세 미만 가입은 폼의 생년월일과 성별을 쓴다(PASS 법정대리인 값이 아니다)',
  (select birth_date || ':' || gender from public.profiles where id = (select v from fx where k = 'u14-form')),
  '2018-05-06:여');
select pg_temp.expect_text('만 14세 미만으로 가입한 학생은 본인 결제 불가',
  public.fn_student_can_pay_alone((select v from fx where k = 'u14-form'))::text, 'false');

-- 폼이 생년월일을 보내지 않으면 가입이 거절된다(birth_date_required). 법정대리인의 생일이 학생 프로필에 들어가지 않고, 생년월일 없는 학생도 만들지 않는다.
-- 성별은 이 화면이 보내지 않으므로 요구하지 않는다(위 첫 가입은 성별을 보냈지만 필수는 아니다).
create function pg_temp.message_of(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || ':' || sqlerrm;
end $$;
grant execute on function pg_temp.message_of(text) to authenticated;

select pg_temp.as_user((select v from fx where k = 'u14-none'));
set local role authenticated;
select pg_temp.u14_signup_sql('sp-u14-none@t.local', 'sp-rid-none', null, null) as q \gset
select pg_temp.message_of(:'q') as got \gset
reset role;
select pg_temp.expect_text('만 14세 미만 가입에 폼 생년월일이 없으면 거절한다', :'got', 'P0001:birth_date_required');
select pg_temp.expect_text('거절된 가입은 생년월일과 성별을 채우지 않는다',
  (select coalesce(birth_date::text, '-') || ':' || coalesce(gender, '-') from public.profiles where id = (select v from fx where k = 'u14-none')),
  '-:-');
select pg_temp.expect_text('거절된 가입은 본인확인을 소비하지 않는다',
  (select (consumed_at is null)::text from public.identity_verifications where request_id = 'sp-rid-none'), 'true');

-- 생년월일만 보내고 성별은 보내지 않아도 가입된다(이 화면은 성별을 보내지 않는다).
insert into fx values ('u14-birth-only', pg_temp.mk_user('sp-u14-bo@t.local', null, 'Asia/Seoul'));
select pg_temp.mk_guardian_iv('sp-rid-bo');
select pg_temp.as_user((select v from fx where k = 'u14-birth-only'));
set local role authenticated;
select pg_temp.u14_signup_sql('sp-u14-bo@t.local', 'sp-rid-bo', '2018-05-06', null) as q \gset
:q ;
reset role;
select pg_temp.expect_text('생년월일만 보내면 성별은 비어 있고 생년월일은 폼 값이다',
  (select birth_date::text || ':' || coalesce(gender, '-') from public.profiles where id = (select v from fx where k = 'u14-birth-only')),
  '2018-05-06:-');

-- ---------------------------------------------------------------------
-- 15. 만 14세 계산: 생일 당일부터, 2월 29일생은 평년에 3월 1일부터(민법 제160조 제3항).
-- ---------------------------------------------------------------------
select pg_temp.expect_text('2월 29일생은 평년 2월 28일에 만 14세 전', public.fn_age_14_reached('2012-02-29', '2026-02-28')::text, 'false');
select pg_temp.expect_text('2월 29일생은 평년 3월 1일에 만 14세', public.fn_age_14_reached('2012-02-29', '2026-03-01')::text, 'true');
select pg_temp.expect_text('2월 29일생은 윤년 2월 29일에 만 14세', public.fn_age_14_reached('2012-02-29', '2026-02-28'::date + 365 * 2 + 1)::text, 'true');
select pg_temp.expect_text('생일 하루 전은 만 14세 전', public.fn_age_14_reached('2012-05-06', '2026-05-05')::text, 'false');
select pg_temp.expect_text('생일 당일은 만 14세', public.fn_age_14_reached('2012-05-06', '2026-05-06')::text, 'true');

-- 16. 동의만 함 RPC 는 로그인한 사용자만 실행한다(anon 과 public 은 불가).
select pg_temp.expect_text('fn_consent_enrollment 는 anon 이 실행할 수 없다', has_function_privilege('anon', 'public.fn_consent_enrollment(text)', 'execute')::text, 'false');
select pg_temp.expect_text(
  'fn_consent_enrollment 는 PUBLIC 에 열려 있지 않다',
  (not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = 'public.fn_consent_enrollment(text)'::regprocedure and a.grantee = 0))::text,
  'true'
);
select pg_temp.expect_text('fn_consent_enrollment 는 authenticated 가 실행할 수 있다', has_function_privilege('authenticated', 'public.fn_consent_enrollment(text)', 'execute')::text, 'true');

-- ---------------------------------------------------------------------
-- 17. 생년월일 첫 입력 규칙은 DB 가 지킨다(트리거 fn_profiles_lock_identity_fields). REST 로 profiles 를 직접 고쳐도 같다.
--     비어 있던 생년월일에 값이 들어갈 때, 관리자와 서비스 롤이 아닌 로그인 세션은 학생이어야 하고(WC160), 날짜는 오늘보다 앞서야 하고(WC159),
--     법정대리인 본인확인(under14_guardian)이 있으면 그 확인 날짜에 만 14세 미만이어야 한다(WC161).
-- ---------------------------------------------------------------------
-- 앞 절의 가입 RPC 가 같은 트랜잭션에 남긴 게이트 표시를 지운다(실제 REST 요청은 요청마다 트랜잭션이 따로다).
select set_config('app.member_type_set_via_rpc', '', true);

create function pg_temp.as_role(p_uid uuid, p_role text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claim.role', p_role, true);
end $$;

grant execute on function pg_temp.as_role(uuid, text) to authenticated;
grant execute on function pg_temp.expect_text(text, text, text) to authenticated;

-- 본인 행의 생년월일을 직접 UPDATE 해 나는 SQLSTATE. 오류가 없으면 'ok'.
create function pg_temp.set_birth_state(p_id uuid, p_birth date) returns text
language plpgsql as $$
begin
  update public.profiles set birth_date = p_birth where id = p_id;
  return 'ok';
exception when others then
  return sqlstate;
end $$;
grant execute on function pg_temp.set_birth_state(uuid, date) to authenticated;

insert into fx values ('bd-parent', pg_temp.mk_user('bd-parent@t.local', 'parent', 'Asia/Seoul'));
insert into fx values ('bd-plain', pg_temp.mk_user('bd-plain@t.local', 'student', 'Asia/Seoul'));
insert into fx values ('bd-guard', pg_temp.mk_user('bd-guard@t.local', 'student', 'Asia/Seoul'));
insert into fx values ('bd-guard2', pg_temp.mk_user('bd-guard2@t.local', 'student', 'Asia/Seoul'));
insert into fx values ('bd-admin', pg_temp.mk_user('bd-admin@t.local', 'parent', 'Asia/Seoul'));
update public.profiles set role = 'admin' where id = (select v from fx where k = 'bd-admin');
insert into public.identity_verifications (request_id, purpose, status, is_under14, birth_date, gender, mobile, verified_at, expires_at, user_id)
select 'sp-bd-' || k, 'under14_guardian', 'verified', false, date '1980-05-06', '1', '01070000002', now() - interval '1 minute', now() + interval '1 hour', v
  from fx where k in ('bd-guard', 'bd-guard2');

select v as bd_parent from fx where k = 'bd-parent' \gset
select v as bd_plain from fx where k = 'bd-plain' \gset
select v as bd_guard from fx where k = 'bd-guard' \gset
select v as bd_guard2 from fx where k = 'bd-guard2' \gset
select v as bd_admin from fx where k = 'bd-admin' \gset
select public.fn_local_date(now(), 'Asia/Seoul') as seoul_today \gset

set local role authenticated;
select pg_temp.as_role(:'bd_parent', 'authenticated');
select pg_temp.set_birth_state(:'bd_parent', '2000-01-01') as got \gset
select pg_temp.expect_text('학생이 아닌 프로필의 생년월일 첫 입력', :'got', 'WC160');

select pg_temp.as_role(:'bd_plain', 'authenticated');
select pg_temp.set_birth_state(:'bd_plain', :'seoul_today') as got \gset
select pg_temp.expect_text('오늘 날짜의 생년월일', :'got', 'WC159');
select pg_temp.set_birth_state(:'bd_plain', (:'seoul_today'::date + 1)) as got \gset
select pg_temp.expect_text('내일 날짜의 생년월일', :'got', 'WC159');
select pg_temp.set_birth_state(:'bd_plain', '2010-01-01') as got \gset
select pg_temp.expect_text('올바른 생년월일 첫 입력', :'got', 'ok');
select pg_temp.set_birth_state(:'bd_plain', '2009-01-01') as got \gset
select pg_temp.expect_text('이미 있는 생년월일은 바꿀 수 없다(기존 잠금)', :'got', 'P0001');

select pg_temp.as_role(:'bd_guard', 'authenticated');
select pg_temp.set_birth_state(:'bd_guard', '1990-01-01') as got \gset
select pg_temp.expect_text('법정대리인 가입 학생이 성인 날짜를 넣으면 거절', :'got', 'WC161');
select pg_temp.set_birth_state(:'bd_guard', (:'seoul_today'::date - interval '14 years')::date) as got \gset
select pg_temp.expect_text('법정대리인 가입 학생이 만 14세가 된 날짜를 넣으면 거절', :'got', 'WC161');
select pg_temp.set_birth_state(:'bd_guard', (:'seoul_today'::date - interval '10 years')::date) as got \gset
select pg_temp.expect_text('법정대리인 가입 학생이 만 14세 미만 날짜를 넣으면 통과', :'got', 'ok');

select pg_temp.as_role(:'bd_admin', 'authenticated');
select pg_temp.set_birth_state(:'bd_admin', (:'seoul_today'::date + 1)) as got \gset
select pg_temp.expect_text('관리자는 이 규칙을 타지 않는다', :'got', 'ok');
reset role;

select pg_temp.as_role(:'bd_guard2', 'service_role');
select pg_temp.set_birth_state(:'bd_guard2', '1990-01-01') as got \gset
select pg_temp.expect_text('서비스 롤은 이 규칙을 타지 않는다', :'got', 'ok');

-- 가입 RPC(complete_signup_profile)가 같은 UPDATE 경로로 생년월일을 넣는 학부모 가입은 통과한다.
insert into fx values ('bd-signup-parent', pg_temp.mk_user('bd-sp@t.local', null, 'Asia/Seoul'));
select v as bd_sp from fx where k = 'bd-signup-parent' \gset
insert into public.phone_verifications (phone, code_hash, purpose, verified_at, expires_at)
values ('01055550001', 'x', 'parent_signup', now(), now() + interval '1 hour');
select pg_temp.as_user(:'bd_sp');
set local role authenticated;
select pg_temp.message_of($f$select public.complete_signup_profile(
  p_name => 'bd-sp', p_username => 'bd-sp@t.local', p_phone => '010-5555-0001', p_email => 'bd-sp@t.local',
  p_region => '', p_school_type => '', p_school_name => '',
  p_member_type => 'parent', p_terms_service_agreed => true, p_privacy_required_agreed => true,
  p_identity_required_agreed => false, p_privacy_optional_agreed => false,
  p_marketing_agreed => false, p_ads_agreed => false, p_birth_date => '1985-03-04'::date, p_gender => '여', p_org_code => '')$f$) as got \gset
reset role;
select pg_temp.expect_text('학부모 가입은 생년월일을 저장한다', :'got' || ':' || (select birth_date::text from public.profiles where id = :'bd_sp'), 'ok:1985-03-04');

-- ---------------------------------------------------------------------
-- 18. complete_signup_profile 의 나이 검증: 법정대리인 가입은 만 14세 미만 날짜만, 본인확인 없는 가입은 만 14세 이상 날짜만.
-- ---------------------------------------------------------------------
insert into fx values ('u14-adult', pg_temp.mk_user('sp-u14-adult@t.local', null, 'Asia/Seoul'));
select pg_temp.mk_guardian_iv('sp-rid-adult');
select v as u14_adult from fx where k = 'u14-adult' \gset
select pg_temp.as_user(:'u14_adult');
set local role authenticated;
select pg_temp.u14_signup_sql('sp-u14-adult@t.local', 'sp-rid-adult', '1990-01-01', null) as q \gset
select pg_temp.message_of(:'q') as got \gset
reset role;
select pg_temp.expect_text('법정대리인 가입에 성인 생년월일을 보내면 거절한다', :'got', 'P0001:birth_date_not_under14');
select pg_temp.expect_text('거절된 가입은 본인확인을 소비하지 않는다(성인 날짜)',
  (select (consumed_at is null)::text from public.identity_verifications where request_id = 'sp-rid-adult'), 'true');

-- 오늘 기준 정확히 만 14세가 된 날짜도 만 14세 미만이 아니다.
select pg_temp.as_user(:'u14_adult');
set local role authenticated;
select pg_temp.u14_signup_sql('sp-u14-adult@t.local', 'sp-rid-adult', (public.fn_local_date(now(), 'Asia/Seoul') - interval '14 years')::date::text, null) as q \gset
select pg_temp.message_of(:'q') as got \gset
reset role;
select pg_temp.expect_text('법정대리인 가입에 오늘 만 14세가 된 날짜를 보내면 거절한다', :'got', 'P0001:birth_date_not_under14');

-- 본인확인 없이 가입하는 학생이 만 14세 미만 날짜를 보내면 거절한다(identity_not_verified).
insert into fx values ('kid-noiv', pg_temp.mk_user('sp-kid-noiv@t.local', null, 'Asia/Seoul'));
select v as kid_noiv from fx where k = 'kid-noiv' \gset
select pg_temp.as_user(:'kid_noiv');
set local role authenticated;
select pg_temp.message_of($f$select public.complete_signup_profile(
  p_name => 'kid', p_username => 'sp-kid-noiv@t.local', p_phone => '010-5555-0002', p_email => 'sp-kid-noiv@t.local',
  p_region => '서울', p_school_type => '중학교', p_school_name => 'sp-school',
  p_member_type => 'student', p_terms_service_agreed => true, p_privacy_required_agreed => true,
  p_identity_required_agreed => true, p_privacy_optional_agreed => false,
  p_marketing_agreed => false, p_ads_agreed => false, p_birth_date => (current_date - interval '10 years')::date,
  p_gender => '남', p_org_code => '')$f$) as got \gset
reset role;
select pg_temp.expect_text('본인확인 없이 만 14세 미만 학생이 가입하면 거절한다', :'got', 'P0001:identity_not_verified');

-- ---------------------------------------------------------------------
-- 19. 가입을 마친 회원(member_type 있음)의 같은 유형 재호출은 아무것도 쓰지 않고 첫 호출과 같은 모양의 응답을 돌려준다.
-- ---------------------------------------------------------------------
create function pg_temp.re_signup_sql(p_email text, p_type text, p_phone text, p_rid text, p_birth text) returns text
language sql as $$
  select format($f$select public.complete_signup_profile(
    p_name => %1$L, p_username => %1$L, p_phone => %3$L, p_email => %1$L,
    p_region => '서울', p_school_type => '중학교', p_school_name => 'sp-re-school',
    p_member_type => %2$L, p_terms_service_agreed => true, p_privacy_required_agreed => true,
    p_identity_required_agreed => true, p_privacy_optional_agreed => false,
    p_marketing_agreed => false, p_ads_agreed => false, p_guardian_phone => '010-0000-0000',
    p_guardian_consent => true, p_identity_request_id => %4$L, p_birth_date => %5$L::date,
    p_gender => '남', p_org_code => '')$f$, p_email, p_type, p_phone, p_rid, p_birth)
$$;
grant execute on function pg_temp.re_signup_sql(text, text, text, text, text) to authenticated;

-- 19-1. 법정대리인 본인확인으로 가입해 생년월일이 빈 학생이 본인확인 없이 성인 날짜로 다시 불러도 아무것도 바뀌지 않는다.
insert into fx values ('re-null', pg_temp.mk_user('sp-re-null@t.local', 'student', 'Asia/Seoul'));
select v as re_null from fx where k = 're-null' \gset
insert into public.identity_verifications (request_id, purpose, status, is_under14, birth_date, gender, mobile, verified_at, expires_at, consumed_at, user_id)
values ('sp-rid-re-null', 'under14_guardian', 'verified', false, date '1980-05-06', '1', '01070000001', now() - interval '1 day', now() - interval '23 hours', now() - interval '1 day', :'re_null');
insert into public.phone_verifications (phone, code_hash, purpose, verified_at, expires_at)
values ('01055550003', 'x', 'signup', now(), now() + interval '1 hour');
select ctid::text as re_ctid from public.profiles where id = :'re_null' \gset
select pg_temp.as_user(:'re_null');
set local role authenticated;
select pg_temp.message_of(pg_temp.re_signup_sql('sp-re-null@t.local', 'student', '010-5555-0003', '', '1990-01-01')) as got \gset
reset role;
select pg_temp.expect_text('생년월일이 빈 학생의 재호출은 성공', :'got', 'ok');
select pg_temp.expect_text('재호출은 프로필 행을 쓰지 않는다',
  (select (ctid::text = :'re_ctid')::text || ':' || coalesce(birth_date::text, '-') from public.profiles where id = :'re_null'), 'true:-');
select pg_temp.expect_text('재호출 뒤에도 본인 결제 불가', public.fn_student_can_pay_alone(:'re_null')::text, 'false');
select pg_temp.expect_text('재호출은 문자 인증을 소비하지 않고 약관 이력과 연결코드를 만들지 않는다',
  (select (consumed_at is null)::text from public.phone_verifications where phone = '01055550003')
  || ':' || (select count(*) from public.user_term_agreements where user_id = :'re_null')
  || ':' || (select count(*) from public.student_link_codes where student_id = :'re_null'),
  'true:0:0');

-- 19-2. 인증을 이미 소비한 정상 재시도는 첫 응답과 같은 응답을 받고 프로필은 하나다.
insert into fx values ('re-retry', pg_temp.mk_user('sp-re-retry@t.local', null, 'Asia/Seoul'));
select v as re_retry from fx where k = 're-retry' \gset
select pg_temp.mk_guardian_iv('sp-rid-retry');
insert into public.phone_verifications (phone, code_hash, purpose, verified_at, expires_at)
values ('01055550004', 'x', 'signup', now(), now() + interval '1 hour');
select pg_temp.re_signup_sql('sp-re-retry@t.local', 'student', '010-5555-0004', 'sp-rid-retry', '2018-05-06') as q \gset
select pg_temp.as_user(:'re_retry');
set local role authenticated;
:q \gset
reset role;
select :'complete_signup_profile' as first_response \gset
select ctid::text as re_ctid from public.profiles where id = :'re_retry' \gset
set local role authenticated;
:q \gset
reset role;
select pg_temp.expect_text('재시도 응답은 첫 응답과 같다', :'complete_signup_profile', :'first_response');
select pg_temp.expect_text('재시도 응답의 법정대리인 가입 표시', (:'first_response'::jsonb) ->> 'under14', 'true');
select pg_temp.expect_text('재시도 뒤 프로필은 하나이고 다시 쓰지 않았다',
  (select count(*) || ':' || bool_and(ctid::text = :'re_ctid') from public.profiles where email = 'sp-re-retry@t.local'), '1:true');

-- ---------------------------------------------------------------------
-- 20. 법정대리인 본인확인 가입은 학생만, 생년월일은 회원 시간대의 오늘보다 앞서야 한다.
-- ---------------------------------------------------------------------
insert into fx values ('u14-future', pg_temp.mk_user('sp-u14-future@t.local', null, 'Asia/Seoul'));
select v as u14_future from fx where k = 'u14-future' \gset
select pg_temp.mk_guardian_iv('sp-rid-future');
select pg_temp.u14_signup_sql('sp-u14-future@t.local', 'sp-rid-future', (public.fn_local_date(now(), 'Asia/Seoul') + 1)::text, null) as q \gset
select pg_temp.as_user(:'u14_future');
set local role authenticated;
select pg_temp.message_of(:'q') as got \gset
reset role;
select pg_temp.expect_text('법정대리인 가입의 미래 생년월일은 거절한다', :'got', 'P0001:birth_date_not_past');

insert into fx values ('iv-parent', pg_temp.mk_user('sp-iv-parent@t.local', null, 'Asia/Seoul'));
select v as iv_parent from fx where k = 'iv-parent' \gset
select pg_temp.mk_guardian_iv('sp-rid-parent');
insert into public.phone_verifications (phone, code_hash, purpose, verified_at, expires_at)
values ('01055550005', 'x', 'parent_signup', now(), now() + interval '1 hour');
select pg_temp.re_signup_sql('sp-iv-parent@t.local', 'parent', '010-5555-0005', 'sp-rid-parent', '2018-05-06') as q \gset
select pg_temp.as_user(:'iv_parent');
set local role authenticated;
select pg_temp.message_of(:'q') as got \gset
reset role;
select pg_temp.expect_text('학부모가 법정대리인 본인확인을 보내면 거절한다', :'got', 'P0001:identity_purpose_mismatch');
select pg_temp.expect_text('거절된 학부모 가입은 본인확인을 소비하지 않는다',
  (select (consumed_at is null)::text from public.identity_verifications where request_id = 'sp-rid-parent'), 'true');

rollback;
