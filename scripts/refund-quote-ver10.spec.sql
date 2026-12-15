-- =====================================================================
-- 환불 Ver10 SQL 시나리오 스펙 (docs/refund-quote-ver10-design.md §3-5 T1~T19)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/refund-quote-ver10.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다 — 어떤 데이터도 남기지
-- 않는다. 단언 실패는 예외로 터져 psql 이 비정상 종료(ON_ERROR_STOP)한다.
--
-- 시간 축: 산정(fn_refund_quote)은 p_at 인자로 고정 시각을 재현한다
-- (기준 시각 2026-09-01 12:00 KST). 신청·완료 RPC 는 내부에서 now() 를
-- 쓰므로 그 흐름(T3·T14~T19)은 "방금 결제한 주문"으로만 구성한다.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 단언·컨텍스트 헬퍼(pg_temp — 세션 종료와 함께 소멸)
-- ---------------------------------------------------------------------
create function pg_temp.expect_int(t text, got bigint, want bigint) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

create function pg_temp.expect_text(t text, got text, want text) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

create function pg_temp.expect_bool(t text, got boolean, want boolean) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, want;
end $$;

-- auth.uid() 시뮬레이션 — request.jwt.claims 를 트랜잭션 로컬로 세팅.
create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  -- auth.uid() 구현이 신형(request.jwt.claims)·구형(request.jwt.claim.sub)
  -- 어느 쪽이든 통하도록 둘 다 세팅한다.
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

-- 회원 생성 — auth.users + profiles(트리거 유무와 무관하게 upsert).
create function pg_temp.mk_user(p_email text, p_role text, p_member_type text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  -- auth 스키마 버전(로컬 스택/이미지)에 따라 컬럼 구성이 달라 어디에나
  -- 존재하는 최소 컬럼만 넣는다.
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, p_role, p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type, name = excluded.name;
  return v_id;
end $$;

-- 주문 1건 생성(+부여) — items: jsonb 배열 [{slug, list, price}], 부여는
-- 운영과 같은 경로(fn_grant_program_access_for_order)로 만든다.
create function pg_temp.mk_order(
  p_order_id text, p_parent uuid, p_student uuid,
  p_items jsonb, p_discount int, p_paid_at timestamptz
) returns void
language plpgsql as $$
declare
  v_list int := 0;
  it jsonb;
begin
  select coalesce(sum((x->>'list')::int), 0) into v_list
    from jsonb_array_elements(p_items) x;

  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount,
    customer_email, paid_at, created_at,
    student_profile_id, parent_profile_id,
    approval_status, requested_at, responded_at
  ) values (
    p_order_id, p_parent, 'paid', p_order_id, v_list, p_discount, v_list - p_discount,
    'spec@test.local', p_paid_at, p_paid_at,
    p_student, p_parent,
    'approved', p_paid_at, p_paid_at
  );

  for it in select * from jsonb_array_elements(p_items) loop
    insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
    select p_order_id, p.slug, p.service_key, p.name, (it->>'list')::int, (it->>'price')::int, 1, p.id
      from public.products p where p.slug = it->>'slug';
  end loop;

  perform public.fn_grant_program_access_for_order(p_order_id, p_parent, p_paid_at);
end $$;

-- 회차 소비 — 콜멘토 축(session_id 불요)으로 원장에 원본 차감을 남긴다.
create function pg_temp.consume(p_order_id text, p_slug text, p_n int) returns void
language plpgsql as $$
declare
  g record;
begin
  select pg.id, pg.profile_id into g
    from public.program_access_grants pg
    join public.order_items oi on oi.id = pg.order_item_id
   where pg.order_id = p_order_id and oi.product_slug = p_slug and pg.revoked_at is null;
  insert into public.performance_credit_ledger (profile_id, grant_id, delta, source_kind, reason)
  select g.profile_id, g.id, -1, 'mentor_call_booking', 'spec'
    from generate_series(1, p_n);
end $$;

create function pg_temp.mark_accessed(p_order_id text, p_slug text) returns void
language plpgsql as $$
begin
  update public.program_access_grants pg
     set first_accessed_at = pg.starts_at + interval '1 hour'
    from public.order_items oi
   where oi.id = pg.order_item_id
     and pg.order_id = p_order_id and oi.product_slug = p_slug;
end $$;

-- 관리자 승인 절차(접수, 검토중, 승인). 완료 RPC 는 승인된 신청만 받는다. 부른 쪽은 관리자 컨텍스트여야 한다.
create function pg_temp.approve(p_id bigint) returns void
language plpgsql as $$
begin
  perform public.fn_admin_transition_refund(p_id, 'start_review');
  perform public.fn_admin_transition_refund(p_id, 'approve');
end $$;

create function pg_temp.item_id(p_order_id text, p_slug text) returns bigint
language sql as $$
  select oi.id from public.order_items oi
   where oi.order_id = p_order_id and oi.product_slug = p_slug;
$$;

-- ---------------------------------------------------------------------
-- 픽스처 — 테스트 전용 프로그램·상품(§0-3 카탈로그 미러 + [별표 2] 전제)
-- ---------------------------------------------------------------------
insert into public.programs (program_key, name) values
  ('zt-target', 'spec 목표관리'), ('zt-suhaeng', 'spec 수행평가'),
  ('zt-mentor', 'spec 콜멘토'),
  ('zt-a', 'spec A'), ('zt-b', 'spec B'), ('zt-c', 'spec C'),
  ('zt-d', 'spec D'), ('zt-e', 'spec E');

insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days) values
  ('zt', 'spec', 'goal-12m',   'zt-goal-12m',   'zt-target',  300000, 180000, 12, null, null),
  ('zt', 'spec', 'goal-1m',    'zt-goal-1m',    'zt-target',  25000,  25000,  1,  null, null),
  ('zt', 'spec', 'suhaeng-2',  'zt-suhaeng-2',  'zt-suhaeng', 5000,   5000,   1,  2,    null),
  ('zt', 'spec', 'suhaeng-6',  'zt-suhaeng-6',  'zt-suhaeng', 15000,  13500,  3,  6,    null),
  ('zt', 'spec', 'suhaeng-1',  'zt-suhaeng-1',  'zt-suhaeng', 3500,   3500,   null, 1,  30),
  ('zt', 'spec', 'mentor-1',   'zt-mentor-1',   'zt-mentor',  50000,  50000,  null, 1,  30),
  ('zt', 'spec', 'free-item',  'zt-free',       'zt-target',  0,      0,      1,  null, null),
  ('zt', 'spec', 'A',          'zt-pa',         'zt-a',       100000, 80000,  1,  null, null),
  ('zt', 'spec', 'B',          'zt-pb',         'zt-b',       100000, 80000,  1,  null, null),
  ('zt', 'spec', 'C',          'zt-pc',         'zt-c',       100000, 80000,  1,  null, null),
  ('zt', 'spec', 'D',          'zt-pd',         'zt-d',       100000, 80000,  1,  null, null),
  ('zt', 'spec', 'E',          'zt-pe',         'zt-e',       100000, 80000,  1,  null, null);

-- 구성 둘(zt-a 60,000 / zt-b 40,000, 합 100,000)을 가진 패키지. 판매가 80,000.
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days) values
  ('zt', 'spec', 'pack', 'zt-pack', 'zt-a', 100000, 80000, 1, null, null);
insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
select p.id, c.k, 1, null, null, c.price
  from public.products p, (values ('zt-a', 60000), ('zt-b', 40000)) as c(k, price)
 where p.slug = 'zt-pack';

insert into public.coupons (title, discount_amount, slug, grant_type)
values ('spec 50k', 50000, 'zt-coupon-50k', 'auto');

-- 시나리오마다 독립 학생·학부모 쌍(부여 체이닝 간섭 방지).
-- 주문 Z 계열: [별표 2] 전제 — A~E 5종, 정가 각 100,000, 묶음할인을 상품
-- 단가 80,000 으로 모델링, 정액 쿠폰 50,000 → amount 350,000.
-- 주문 Y 계열: goal-12m + suhaeng-2 + 쿠폰 5,000 → amount 180,000.
do $$
declare
  z_items constant jsonb := '[
    {"slug":"zt-pa","list":100000,"price":80000},
    {"slug":"zt-pb","list":100000,"price":80000},
    {"slug":"zt-pc","list":100000,"price":80000},
    {"slug":"zt-pd","list":100000,"price":80000},
    {"slug":"zt-pe","list":100000,"price":80000}]';
  y_items constant jsonb := '[
    {"slug":"zt-goal-12m","list":300000,"price":180000},
    {"slug":"zt-suhaeng-2","list":5000,"price":5000}]';
  p uuid; s uuid;
begin
  p := pg_temp.mk_user('z1-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('z1-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-z1', p, s, z_items, 150000, '2026-08-31 10:00+09');

  p := pg_temp.mk_user('z2-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('z2-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-z2', p, s, z_items, 150000, '2026-08-24 09:00+09');
  perform pg_temp.mark_accessed('zt-z2', 'zt-pa');

  p := pg_temp.mk_user('z3-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('z3-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-z3', p, s, z_items, 150000, now() - interval '1 hour');
  insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount)
  select c.id, p, 'zt-z3', 50000 from public.coupons c where c.slug = 'zt-coupon-50k';

  p := pg_temp.mk_user('y4-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('y4-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-y4', p, s, y_items, 125000, '2026-08-31 10:00+09');

  p := pg_temp.mk_user('y6-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('y6-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-y6', p, s, y_items, 125000, '2026-06-26 10:00+09');
  perform pg_temp.mark_accessed('zt-y6', 'zt-goal-12m');

  p := pg_temp.mk_user('y7-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('y7-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-y7', p, s, y_items, 125000, '2026-08-28 10:00+09');
  perform pg_temp.mark_accessed('zt-y7', 'zt-goal-12m');

  p := pg_temp.mk_user('y9-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('y9-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-y9', p, s,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-08-27 10:00+09');
  perform pg_temp.mark_accessed('zt-y9', 'zt-goal-1m');

  p := pg_temp.mk_user('t10a-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t10a-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t10a', p, s,
    '[{"slug":"zt-suhaeng-1","list":3500,"price":3500}]', 0, '2026-08-01 10:00+09');

  p := pg_temp.mk_user('t10b-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t10b-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t10b', p, s,
    '[{"slug":"zt-suhaeng-1","list":3500,"price":3500}]', 0, '2026-08-04 10:00+09');

  -- REV-01-2#6.11 - 1회권을 쓴 뒤(t6a)와 쓰기 전(t6b, 기간 안).
  p := pg_temp.mk_user('t6a-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t6a-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t6a', p, s,
    '[{"slug":"zt-suhaeng-1","list":3500,"price":3500}]', 0, '2026-08-31 10:00+09');
  perform pg_temp.consume('zt-t6a', 'zt-suhaeng-1', 1);

  p := pg_temp.mk_user('t11a-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t11a-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t11a', p, s,
    '[{"slug":"zt-suhaeng-6","list":15000,"price":13500}]', 1500, '2026-08-15 10:00+09');
  perform pg_temp.consume('zt-t11a', 'zt-suhaeng-6', 2);

  p := pg_temp.mk_user('t11b-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t11b-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t11b', p, s,
    '[{"slug":"zt-suhaeng-6","list":15000,"price":13500}]', 1500, '2026-05-20 10:00+09');
  perform pg_temp.consume('zt-t11b', 'zt-suhaeng-6', 2);

  p := pg_temp.mk_user('t12-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t12-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t12', p, s,
    '[{"slug":"zt-mentor-1","list":50000,"price":50000}]', 0, '2026-08-25 10:00+09');

  p := pg_temp.mk_user('t13-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t13-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t13', p, s,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000},
      {"slug":"zt-free","list":0,"price":0}]', 0, '2026-08-31 10:00+09');

  -- 줄마다 자체 할인 비율이 다르고 정액 쿠폰 30,000원이 붙은 주문(A 정가 100,000 판매 80,000 / B 정가 100,000 판매 100,000).
  p := pg_temp.mk_user('w1-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('w1-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-w1', p, s,
    '[{"slug":"zt-pa","list":100000,"price":80000},{"slug":"zt-pb","list":100000,"price":100000}]',
    30000, '2026-08-31 10:00+09');

  -- 패키지 줄(구성 둘) + 단일 상품 줄 + 정액 쿠폰 20,000원. 쿠폰 몫은 개별 정가 100,000 / 100,000 이라 10,000 씩이다.
  p := pg_temp.mk_user('w2-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('w2-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-w2', p, s,
    '[{"slug":"zt-pack","list":100000,"price":80000},{"slug":"zt-pc","list":100000,"price":100000}]',
    40000, '2026-08-31 10:00+09');

  -- REV-01-2#6.27: 구성 둘인 패키지 한 줄. 상품 할인만 있고 쿠폰은 없다(안분결제액 a 48,000 / b 32,000).
  p := pg_temp.mk_user('w3-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('w3-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-w3', p, s,
    '[{"slug":"zt-pack","list":100000,"price":80000}]', 20000, '2026-08-31 10:00+09');
  update public.program_access_grants
     set first_accessed_at = starts_at + interval '1 hour'
   where order_id = 'zt-w3' and program_key = 'zt-a';

  p := pg_temp.mk_user('t14-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t14-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t14', p, s, y_items, 125000, now() - interval '1 hour');

  p := pg_temp.mk_user('t15-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t15-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t15', p, s, y_items, 125000, now() - interval '1 hour');

  p := pg_temp.mk_user('t18-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t18-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t18', p, s,
    '[{"slug":"zt-suhaeng-6","list":15000,"price":13500}]', 1500, now() - interval '1 hour');

  p := pg_temp.mk_user('t19-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('t19-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-t19', p, s,
    '[{"slug":"zt-suhaeng-6","list":15000,"price":13500}]', 1500, now() - interval '1 hour');
end $$;

-- 어드민(완료·재산정 RPC 호출자).
do $$ begin perform pg_temp.mk_user('admin@t.local', 'admin', null); end $$;

-- 완료 RPC 는 fn_admin_can('refundRequests','edit') 로 권한을 본다. 같은 방식으로 권한을 준다.
insert into public.admin_resources (key, group_title, label)
values ('refundRequests', 'ver10-spec', '환불 처리')
on conflict (key) do nothing;
insert into public.admin_members (profile_id, status)
select id, 'active' from public.profiles where email = 'admin@t.local';
insert into public.admin_member_permissions (profile_id, resource_key, level)
select id, 'refundRequests', 'edit' from public.profiles where email = 'admin@t.local';

-- ---------------------------------------------------------------------
-- T1~T13 — 산정(fn_refund_quote) 단언. 기준 시각 2026-09-01 12:00 KST.
-- ---------------------------------------------------------------------
do $$
declare
  c_at constant timestamptz := '2026-09-01 12:00+09';
  q record;
  ln jsonb;
begin
  -- 산정은 관리자 컨텍스트로 호출한다(WC005 admin 경로) — 신청 흐름 테스트
  -- (T14~)는 당사자 컨텍스트로 따로 잡는다.
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  -- T1 — [별표 2] 예시 1: A만, 미개시, 7일 내 → 70,000.
  select * into q from public.fn_refund_quote('zt-z1',
    array[pg_temp.item_id('zt-z1', 'zt-pa')], false, c_at);
  perform pg_temp.expect_int('T1 refund', q.refund_amount, 70000);
  perform pg_temp.expect_int('T1 bundle_return', q.bundle_return_amount, 0);
  perform pg_temp.expect_bool('T1 coupon_restore', q.coupon_restore, false);
  perform pg_temp.expect_text('T1 scope', q.scope, 'items');
  perform pg_temp.expect_text('T1 policy', q.policy_code, 'before_start');
  perform pg_temp.expect_bool('T1 within_withdrawal', q.within_withdrawal, true);

  -- T2 — 예시 2: A만, 개시 후 해당 기간 1/3 전, 7일 경과 → 46,667
  --      (⑦ 공제는 현 모델 조건부 할인 부재로 0 — 별표 개정값 26,667은
  --       조건부 할인 컬럼 도입 후에만 재현 가능, §1-A-Z).
  select * into q from public.fn_refund_quote('zt-z2',
    array[pg_temp.item_id('zt-z2', 'zt-pa')], false, c_at);
  perform pg_temp.expect_int('T2 refund', q.refund_amount, 46667);
  perform pg_temp.expect_text('T2 policy', q.policy_code, 'period_tier');
  perform pg_temp.expect_bool('T2 within_withdrawal', q.within_withdrawal, false);

  -- T3(산정부) — 예시 3: 전부, 미개시, 7일 내 → 350,000 + 쿠폰 복원 조건 충족.
  select * into q from public.fn_refund_quote('zt-z3', null, false, now());
  perform pg_temp.expect_int('T3 refund', q.refund_amount, 350000);
  perform pg_temp.expect_bool('T3 coupon_restore', q.coupon_restore, true);
  perform pg_temp.expect_text('T3 scope', q.scope, 'order');

  -- T4 — 주문 Y 안분: 쿠폰 할인액 5,000원을 개별 정가 300,000 / 5,000 으로 나눠 줄 몫 4,918 / 81 (내림).
  --      줄 결제액 goal 175,082 / suhaeng 4,919, 합 180,001 → 클램프 180,000.
  select * into q from public.fn_refund_quote('zt-y4', null, false, c_at);
  perform pg_temp.expect_int('T4 refund(클램프)', q.refund_amount, 180000);
  select x into ln from jsonb_array_elements(q.lines) x
   where x->>'product_slug' = 'zt-goal-12m';
  perform pg_temp.expect_int('T4 goal 안분', (ln->>'paid_allocated')::bigint, 175082);
  select x into ln from jsonb_array_elements(q.lines) x
   where x->>'product_slug' = 'zt-suhaeng-2';
  perform pg_temp.expect_int('T4 suhaeng 안분', (ln->>'paid_allocated')::bigint, 4919);

  -- T5 — Y1: suhaeng-2만, 미개시 → 4,919.
  select * into q from public.fn_refund_quote('zt-y4',
    array[pg_temp.item_id('zt-y4', 'zt-suhaeng-2')], false, c_at);
  perform pg_temp.expect_int('T5 refund', q.refund_amount, 4919);

  -- T6 — Y2: goal만, 개시 후 2개월+α(해당 월 1/3 전), 7일 경과
  --      → 175,082 − 25,000×(2+1/3) = 116,749 (period_monthly_tier).
  select * into q from public.fn_refund_quote('zt-y6',
    array[pg_temp.item_id('zt-y6', 'zt-goal-12m')], false, c_at);
  perform pg_temp.expect_int('T6 refund', q.refund_amount, 116749);
  perform pg_temp.expect_text('T6 policy', q.policy_code, 'period_monthly_tier');
  select x into ln from jsonb_array_elements(q.lines) x;
  perform pg_temp.expect_int('T6 charge_months', (ln->>'charge_months')::bigint, 2);

  -- T7 — Y3: goal만, 개시 후 5일 미만, 7일 내(⑪-2 예외, L=M)
  --      → 175,082 − (175,082/12)×(1/3) = 170,219.
  select * into q from public.fn_refund_quote('zt-y7',
    array[pg_temp.item_id('zt-y7', 'zt-goal-12m')], false, c_at);
  perform pg_temp.expect_int('T7 refund', q.refund_amount, 170219);
  perform pg_temp.expect_text('T7 policy', q.policy_code, 'period_monthly_tier_noreprice');

  -- T8 — T6 + 회사 귀책(⑪-1 예외, L=M)
  --      → 175,082 − (175,082/12)×(7/3) = 141,039.
  select * into q from public.fn_refund_quote('zt-y6',
    array[pg_temp.item_id('zt-y6', 'zt-goal-12m')], true, c_at);
  perform pg_temp.expect_int('T8 refund', q.refund_amount, 141039);
  perform pg_temp.expect_text('T8 policy', q.policy_code, 'period_monthly_tier_noreprice');

  -- T9 — goal-1m, 개시 후 5/31 경과 → ②-2 계단 2/3 절상 = 16,667.
  select * into q from public.fn_refund_quote('zt-y9', null, false, c_at);
  perform pg_temp.expect_int('T9 refund', q.refund_amount, 16667);
  perform pg_temp.expect_text('T9 policy', q.policy_code, 'period_tier');

  -- T10 — suhaeng-1(유효기간 30일): 만료 후 0 / 만료 전 전액.
  select * into q from public.fn_refund_quote('zt-t10a', null, false, c_at);
  perform pg_temp.expect_int('T10 만료 후', q.refund_amount, 0);
  perform pg_temp.expect_text('T10 만료 policy', q.policy_code, 'expired');
  select * into q from public.fn_refund_quote('zt-t10b', null, false, c_at);
  perform pg_temp.expect_int('T10 만료 전', q.refund_amount, 3500);
  perform pg_temp.expect_text('T10 만료 전 policy', q.policy_code, 'before_start');

  -- T10a: 이용권 유효기간은 구매일부터 30일이다(REV-01-2#6.11, 제33조의1 ⑥, PRD-04#10). 결제한 날 2026-08-04에 30일을 더한 2026-09-03까지 쓰고 끝나는 시각은 그다음 날 0시다(구매자 시간대 Asia/Seoul).
  perform pg_temp.expect_bool('T10a 유효기간 끝은 구매일 + 30일',
    (select g.expires_at = '2026-09-04 00:00+09'::timestamptz
       from public.program_access_grants g where g.order_id = 'zt-t10b'), true);

  -- T10b: 1회권은 이용 개시 전까지만 철회한다. 쓰기 전 전액(T10 만료 전), 쓴 뒤 0(제33조의1 ④).
  select * into q from public.fn_refund_quote('zt-t6a', null, false, c_at);
  perform pg_temp.expect_int('T10b 1회권 사용 후', q.refund_amount, 0);
  perform pg_temp.expect_text('T10b 1회권 사용 후 policy', q.policy_code, 'single_use_closed');

  -- T11 — suhaeng-6 2회 사용: 기간 내 ceil(13,500×4/6)=9,000 / 만료 후 0.
  select * into q from public.fn_refund_quote('zt-t11a', null, false, c_at);
  perform pg_temp.expect_int('T11 기간 내', q.refund_amount, 9000);
  perform pg_temp.expect_text('T11 policy', q.policy_code, 'sessions_prorated');
  select * into q from public.fn_refund_quote('zt-t11b', null, false, c_at);
  perform pg_temp.expect_int('T11 만료 후', q.refund_amount, 0);
  perform pg_temp.expect_text('T11 만료 policy', q.policy_code, 'expired');

  -- T12 — mentor-1 미사용(소비 원장 없음 — 콜멘토 소비 함수 미구현 제한).
  select * into q from public.fn_refund_quote('zt-t12', null, false, c_at);
  perform pg_temp.expect_int('T12 refund', q.refund_amount, 50000);
  perform pg_temp.expect_text('T12 policy', q.policy_code, 'before_start');

  -- T13a — 쿠폰 할인액 10,000원만 개별 정가 비율로 나눈다: A 80,000 − 5,000 = 75,000, B 100,000 − 5,000 = 95,000.
  --         환불 산정의 줄 안분결제액이 부여 때의 줄 몫(fn_order_paid_split)과 같다.
  select * into q from public.fn_refund_quote('zt-w1',
    array[pg_temp.item_id('zt-w1', 'zt-pa')], false, c_at);
  perform pg_temp.expect_int('T13a A 줄 환불', q.refund_amount, 75000);
  -- 여러 상품 주문에는 함께 사야 받는 할인이 없어 반환금은 늘 0원이다(REV-01-2#6.14, 제33조의2 ⑦ 1호).
  perform pg_temp.expect_int('T13a 줄 환불은 반환금을 빼지 않는다', q.bundle_return_amount, 0);
  select * into q from public.fn_refund_quote('zt-w1',
    array[pg_temp.item_id('zt-w1', 'zt-pb')], false, c_at);
  perform pg_temp.expect_int('T13a B 줄 환불', q.refund_amount, 95000);
  select * into q from public.fn_refund_quote('zt-w1', null, false, c_at);
  perform pg_temp.expect_int('T13a 전부 환불', q.refund_amount, 170000);
  perform pg_temp.expect_int('T13a 전부 환불은 반환금을 빼지 않는다', q.bundle_return_amount, 0);

  -- T13b — 패키지 줄의 결제액 70,000원(80,000 − 쿠폰 몫 10,000)을 구성 개별 정가 60,000 / 40,000 으로 나눈 42,000 / 28,000 이
  --         구성(grant)마다의 안분결제액이다. 줄 전체를 구성마다 다시 쓰지 않는다(REV 462).
  select * into q from public.fn_refund_quote('zt-w2',
    array[pg_temp.item_id('zt-w2', 'zt-pack')], false, c_at);
  perform pg_temp.expect_int('T13b 패키지 두 구성 환불', q.refund_amount, 70000);
  update public.program_access_grants
     set revoked_at = now(), revoke_reason = 'spec'
   where order_id = 'zt-w2' and program_key = 'zt-b';
  select * into q from public.fn_refund_quote('zt-w2',
    array[pg_temp.item_id('zt-w2', 'zt-pack')], false, c_at);
  perform pg_temp.expect_int('T13b 구성 하나만 남으면 그 구성의 몫만', q.refund_amount, 42000);

  -- T13c: 이용을 시작한 구성(a)이 있는 패키지를 통째로 환불하면 구성마다 센 금액을 더하고 반환금은 빼지 않는다(REV-01-2#6.27).
  --        a(안분결제액 48,000, 1개월 계단 1/3 전)는 ceil(48,000 x 2/3) = 32,000, b(미개시)는 안분결제액 32,000 전액이다.
  select * into q from public.fn_refund_quote('zt-w3', null, false, c_at);
  perform pg_temp.expect_int('T13c 패키지 통째 환불은 구성 금액의 합', q.refund_amount, 64000);
  perform pg_temp.expect_int('T13c 반환금은 빼지 않는다', q.bundle_return_amount, 0);
  perform pg_temp.expect_text('T13c scope', q.scope, 'order');

  -- T13 — 정가 0 라인: free_item 0원, 나머지가 안분 전액.
  select * into q from public.fn_refund_quote('zt-t13', null, false, c_at);
  perform pg_temp.expect_int('T13 refund', q.refund_amount, 25000);
  select x into ln from jsonb_array_elements(q.lines) x
   where x->>'product_slug' = 'zt-free';
  perform pg_temp.expect_text('T13 free policy', ln->>'policy_code', 'free_item');
  perform pg_temp.expect_int('T13 free refund', (ln->>'refund')::bigint, 0);
end $$;

-- ---------------------------------------------------------------------
-- T14 — 열린 신청과 항목 겹침(WC061)·전체끼리 중복(WC007)
-- ---------------------------------------------------------------------
do $$
declare
  v_parent uuid;
  v_suh bigint := pg_temp.item_id('zt-t14', 'zt-suhaeng-2');
  v_goal bigint := pg_temp.item_id('zt-t14', 'zt-goal-12m');
  r public.refund_requests;
begin
  select parent_profile_id into v_parent from public.orders where id = 'zt-t14';
  perform pg_temp.as_user(v_parent);

  r := public.fn_request_refund('zt-t14', 'spec', null, null, null, array[v_suh]);
  perform pg_temp.expect_int('T14 부분 신청 금액', r.amount, 4919);
  perform pg_temp.expect_text('T14 terms_version', r.terms_version, 'v10');

  -- 같은 항목 재신청 → WC061.
  begin
    perform public.fn_request_refund('zt-t14', 'spec', null, null, null, array[v_suh]);
    raise exception '[FAIL] T14 같은 항목 재신청이 거부되지 않았다';
  exception when sqlstate 'WC061' then
    raise notice '[PASS] T14 항목 겹침 WC061';
  end;

  -- 주문 전체 신청(열린 부분 신청과 겹침) → WC061.
  begin
    perform public.fn_request_refund('zt-t14', 'spec', null, null, null, null);
    raise exception '[FAIL] T14 전체 신청이 거부되지 않았다';
  exception when sqlstate 'WC061' then
    raise notice '[PASS] T14 전체↔부분 겹침 WC061';
  end;

  -- 겹치지 않는 항목 신청은 허용된다(부분 신청 공존, §2-10).
  r := public.fn_request_refund('zt-t14', 'spec', null, null, null, array[v_goal]);
  perform pg_temp.expect_int('T14 비겹침 신청 금액', r.amount, 175082);

  -- goal 신청과 다시 겹치면 → WC061.
  begin
    perform public.fn_request_refund('zt-t14', 'spec', null, null, null, array[v_goal, v_suh]);
    raise exception '[FAIL] T14 goal 겹침이 거부되지 않았다';
  exception when sqlstate 'WC061' then
    raise notice '[PASS] T14 goal 겹침 WC061';
  end;
end $$;

-- ---------------------------------------------------------------------
-- T3(완료부)·T15·T16·T17 — 부분환불 완료 → 두 번째 신청 → 전부 완료
-- ---------------------------------------------------------------------
do $$
declare
  v_parent uuid;
  v_admin uuid := (select id from public.profiles where email = 'admin@t.local');
  v_suh bigint := pg_temp.item_id('zt-t15', 'zt-suhaeng-2');
  v_goal_alive int;
  r public.refund_requests;
  q record;
begin
  -- T15 1단계 — suhaeng-2 부분 신청·완료.
  select parent_profile_id into v_parent from public.orders where id = 'zt-t15';
  perform pg_temp.as_user(v_parent);
  r := public.fn_request_refund('zt-t15', 'spec', null, null, null, array[v_suh]);
  perform pg_temp.expect_int('T15 부분 신청 금액', r.amount, 4919);

  perform pg_temp.as_user(v_admin);
  perform pg_temp.approve(r.id);
  r := public.fn_complete_refund(r.id, 'spec 부분 완료');
  perform pg_temp.expect_text('T15 부분 완료 status', r.status, 'completed');

  -- T16 — 잔여 grant 생존, 캐시 동기화, orders.status 유지.
  select count(*) into v_goal_alive
    from public.program_access_grants g
    join public.order_items oi on oi.id = g.order_item_id
   where g.order_id = 'zt-t15' and g.revoked_at is null and oi.product_slug = 'zt-goal-12m';
  perform pg_temp.expect_int('T16 goal grant 생존', v_goal_alive, 1);
  perform pg_temp.expect_text('T16 orders.status',
    (select status from public.orders where id = 'zt-t15'), 'paid');
  perform pg_temp.expect_text('T16 suhaeng 캐시 종결',
    (select pa.payment_status from public.program_access pa
      where pa.id = (select student_profile_id from public.orders where id = 'zt-t15')
        and pa.program_key = 'zt-suhaeng'), 'refunded');
  perform pg_temp.expect_text('T16 goal 캐시 활성',
    (select pa.access_status from public.program_access pa
      where pa.id = (select student_profile_id from public.orders where id = 'zt-t15')
        and pa.program_key = 'zt-target'), 'active');

  -- T15 2단계 — 회수된 라인 재신청은 WC060, 잔여 전체 신청은 클램프
  -- (amount − 완료 누적 = 180,000 − 4,919 = 175,081).
  perform pg_temp.as_user(v_parent);
  begin
    perform public.fn_request_refund('zt-t15', 'spec', null, null, null, array[v_suh]);
    raise exception '[FAIL] T15 회수 라인 재신청이 거부되지 않았다';
  exception when sqlstate 'WC060' then
    raise notice '[PASS] T15 회수 라인 WC060';
  end;

  select * into q from public.fn_refund_quote('zt-t15', null, false, now());
  perform pg_temp.expect_int('T15 잔여 견적(클램프)', q.refund_amount, 175081);

  r := public.fn_request_refund('zt-t15', 'spec', null, null, null, null);
  perform pg_temp.expect_int('T15 잔여 신청 금액', r.amount, 175081);

  -- T17 — 전부 완료: orders refunded, 모든 grant 회수.
  perform pg_temp.as_user(v_admin);
  perform pg_temp.approve(r.id);
  r := public.fn_complete_refund(r.id, 'spec 전부 완료');
  perform pg_temp.expect_text('T17 orders.status',
    (select status from public.orders where id = 'zt-t15'), 'refunded');
  perform pg_temp.expect_int('T17 잔여 grant 0',
    (select count(*) from public.program_access_grants g
      where g.order_id = 'zt-t15' and g.revoked_at is null), 0);

  -- T3(완료부) — 전부 청약철회 완료 시 쿠폰 사용 이력 자동 복원.
  select parent_profile_id into v_parent from public.orders where id = 'zt-z3';
  perform pg_temp.as_user(v_parent);
  r := public.fn_request_refund('zt-z3', 'spec', null, null, null, null);
  perform pg_temp.expect_int('T3 전부 신청 금액', r.amount, 350000);

  perform pg_temp.as_user(v_admin);
  perform pg_temp.approve(r.id);
  r := public.fn_complete_refund(r.id, 'spec 철회 완료');
  perform pg_temp.expect_text('T3 완료 status', r.status, 'completed');
  perform pg_temp.expect_bool('T3 coupon_restored_at 기록', r.coupon_restored_at is not null, true);
  perform pg_temp.expect_text('T3 redemption void_reason',
    (select cr.void_reason from public.coupon_redemptions cr where cr.order_id = 'zt-z3'),
    'refund_withdrawal_full');
  perform pg_temp.expect_bool('T3 redemption voided',
    (select cr.voided_at is not null from public.coupon_redemptions cr where cr.order_id = 'zt-z3'),
    true);
end $$;

-- ---------------------------------------------------------------------
-- T18 — terms_version='v9' 레거시 행: WC039 재견적 비교 우회, WC037 유지
-- ---------------------------------------------------------------------
do $$
declare
  v_admin uuid := (select id from public.profiles where email = 'admin@t.local');
  v_parent uuid;
  v_student uuid;
  v_id bigint;
  r public.refund_requests;
begin
  select parent_profile_id, student_profile_id into v_parent, v_student
    from public.orders where id = 'zt-t18';

  -- Ver9 시절 신청을 재현 — 전액(12,000... 아님: amount 13,500) 승인 상태로
  -- 직접 삽입하고, 신청 후 2회 소비로 현재 v10 견적(9,000)이 신청액보다
  -- 작아지게 만든다. v10 행이면 WC039 로 막힐 상황.
  insert into public.refund_requests (
    user_id, order_id, order_item_id, order_name, amount, reason, status,
    student_profile_id, parent_profile_id, requested_by,
    approval_status, approval_responded_at, gross_amount, policy_code,
    needs_review, terms_version
  ) values (
    v_parent, 'zt-t18', null, 'zt-t18', 13500, 'spec v9', 'requested',
    v_student, v_parent, v_parent,
    'approved', now(), 13500, 'before_start', false, 'v9'
  ) returning id into v_id;

  perform pg_temp.consume('zt-t18', 'zt-suhaeng-6', 2);

  perform pg_temp.as_user(v_admin);
  perform pg_temp.approve(v_id);
  r := public.fn_complete_refund(v_id, 'spec v9 완료');
  perform pg_temp.expect_text('T18 v9 완료(WC039 우회)', r.status, 'completed');
  perform pg_temp.expect_text('T18 orders.status',
    (select status from public.orders where id = 'zt-t18'), 'refunded');
end $$;

-- ---------------------------------------------------------------------
-- T19 — v10 행: 신청 후 추가 소비로 재견적 감소 → WC039 유지
-- ---------------------------------------------------------------------
do $$
declare
  v_admin uuid := (select id from public.profiles where email = 'admin@t.local');
  v_parent uuid;
  r public.refund_requests;
begin
  select parent_profile_id into v_parent from public.orders where id = 'zt-t19';
  perform pg_temp.as_user(v_parent);
  r := public.fn_request_refund('zt-t19', 'spec', null, null, null, null);
  perform pg_temp.expect_int('T19 신청 금액', r.amount, 13500);

  perform pg_temp.as_user(v_admin);
  perform pg_temp.approve(r.id);
  perform pg_temp.consume('zt-t19', 'zt-suhaeng-6', 1);

  begin
    perform public.fn_complete_refund(r.id, 'spec');
    raise exception '[FAIL] T19 재견적 감소가 거부되지 않았다';
  exception when sqlstate 'WC039' then
    raise notice '[PASS] T19 재견적 감소 WC039';
  end;
end $$;

-- ---------------------------------------------------------------------
-- UTC 전환 U4b — 구매자 시간대(profiles.time_zone)로 이용 기간과 환불 월 단계를 계산한다.
-- 기존 서울 구매자 단언(T1~T19)은 그대로이고, 아래는 뉴욕 구매자 단언이다.
-- ---------------------------------------------------------------------
do $$
declare
  p uuid; s uuid;
  g record;
  q record;
  c_paid constant timestamptz := '2026-11-23T03:00:00Z';
begin
  -- U1 뉴욕 1개월권: 현지 11-22 22:00 결제 => 현지 11-22 00:00(=05:00Z) 시작, 12-22 까지 써서 현지 12-23 00:00(=05:00Z) 만료(PRD-04#10.6).
  p := pg_temp.mk_user('ny1-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('ny1-s@t.local', 'user', 'student');
  update public.profiles set time_zone = 'America/New_York' where id = p;
  perform pg_temp.mk_order('zt-ny1', p, s,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, c_paid);
  select pg.starts_at, pg.expires_at into g
    from public.program_access_grants pg where pg.order_id = 'zt-ny1';
  perform pg_temp.expect_text('NY1 starts_at', (g.starts_at at time zone 'UTC')::text, '2026-11-22 05:00:00');
  perform pg_temp.expect_text('NY1 expires_at', (g.expires_at at time zone 'UTC')::text, '2026-12-23 05:00:00');

  -- U2 뉴욕 12개월권 환불: 월 단계는 뉴욕 현지 달력. 1개월째 경계(현지 03-28 00:00 EDT = 04:00Z) 1시간 전.
  p := pg_temp.mk_user('ny2-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('ny2-s@t.local', 'user', 'student');
  update public.profiles set time_zone = 'America/New_York' where id = p;
  perform pg_temp.mk_order('zt-ny2', p, s,
    '[{"slug":"zt-goal-12m","list":300000,"price":180000}]', 120000, '2026-03-01T03:00:00Z');
  perform pg_temp.mark_accessed('zt-ny2', 'zt-goal-12m');
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));
  select * into q from public.fn_refund_quote('zt-ny2', null, false, '2026-03-28T03:00:00Z');
  -- k=0, 그 달 안 경과율 > 1/2 이므로 c=1: 180000 - 25000 * 1 = 155000.
  perform pg_temp.expect_int('NY2 refund', q.refund_amount, 155000);
end $$;

-- 구매자 프로필 행이 없으면 날짜가 조용히 null 이 되지 않고 WC010 으로 거부한다.
-- (FK 가 막는 상태라 트리거를 끄고 프로필 행만 지운다. 트랜잭션 로컬이고 마지막에 ROLLBACK.)
do $$
declare
  p uuid; s uuid;
begin
  p := pg_temp.mk_user('ny3-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('ny3-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-ny3', p, s,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-11-23T03:00:00Z');
  set local session_replication_role = replica;
  delete from public.profiles where id = p;
  set local session_replication_role = origin;

  begin
    perform public.fn_grant_program_access_for_order('zt-ny3', p, '2026-11-23T03:00:00Z');
    raise exception '[FAIL] NY3 부여가 거부되지 않았다';
  exception when sqlstate 'WC010' then
    raise notice '[PASS] NY3 부여 구매자 프로필 없음 WC010';
  end;

  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));
  begin
    perform * from public.fn_refund_quote('zt-ny3', null, false, '2026-11-24T03:00:00Z');
    raise exception '[FAIL] NY3 환불 산정이 거부되지 않았다';
  exception when sqlstate 'WC010' then
    raise notice '[PASS] NY3 환불 구매자 프로필 없음 WC010';
  end;
end $$;

-- ---------------------------------------------------------------------
-- Ver11 [별표 1], REV-01-2#6.17: 경과일수는 이용 개시 시점(first_accessed_at)부터 센다. 7일 청약철회는 공급일부터다.
-- ---------------------------------------------------------------------
create function pg_temp.access_at(p_order_id text, p_slug text, p_at timestamptz) returns void
language sql as $$
  update public.program_access_grants pg
     set first_accessed_at = p_at
    from public.order_items oi
   where oi.id = pg.order_item_id
     and pg.order_id = p_order_id and oi.product_slug = p_slug;
$$;

do $$
declare
  p uuid; s uuid;
  q record;
begin
  p := pg_temp.mk_user('u1-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('u1-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-u1', p, s,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-08-01 10:00+09');
  perform pg_temp.access_at('zt-u1', 'zt-goal-1m', '2026-08-20 10:00+09');
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  -- 공급 27일 뒤지만 개시 8일 뒤라 1/3 경과 전: 25,000 x 2/3 올림 = 16,667.
  select * into q from public.fn_refund_quote('zt-u1', null, false, '2026-08-28 10:00+09');
  perform pg_temp.expect_int('U1 개시 시점 기준 경과율', q.refund_amount, 16667);
  perform pg_temp.expect_bool('U1 7일 청약철회는 공급일부터', q.within_withdrawal, false);
end $$;

-- ---------------------------------------------------------------------
-- Ver11 제33조의1 ②, 제33조의2: 1개월 초과 과정의 그 달 계단과 남은 달, 1개월 과정의 계단, 패키지 통째 환불
-- ---------------------------------------------------------------------
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days) values
  ('zt', 'spec', 'goal-3m', 'zt-goal-3m', 'zt-target', 30000, 30000, 3, null, null);

do $$
declare
  p uuid; s uuid;
  q record;
begin
  p := pg_temp.mk_user('u2-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('u2-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-u2', p, s,
    '[{"slug":"zt-goal-3m","list":30000,"price":30000}]', 0, '2026-06-01 10:00+09');
  perform pg_temp.access_at('zt-u2', 'zt-goal-3m', '2026-06-01 10:00+09');
  p := pg_temp.mk_user('u3-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('u3-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-u3', p, s,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-06-01 10:00+09');
  perform pg_temp.access_at('zt-u3', 'zt-goal-1m', '2026-06-01 10:00+09');
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  -- 둘째 달 1/3 경과 전: 그 달 2/3(6,667)에 남은 한 달 10,000.
  select * into q from public.fn_refund_quote('zt-u2', null, false, '2026-07-05 10:00+09');
  perform pg_temp.expect_int('U2 그 달 1/3 전 + 남은 달', q.refund_amount, 16667);
  select * into q from public.fn_refund_quote('zt-u2', null, false, '2026-07-13 10:00+09');
  perform pg_temp.expect_int('U2 그 달 1/2 전 + 남은 달', q.refund_amount, 15000);
  select * into q from public.fn_refund_quote('zt-u2', null, false, '2026-07-20 10:00+09');
  perform pg_temp.expect_int('U2 그 달 1/2 뒤는 남은 달만', q.refund_amount, 10000);

  -- 1개월 과정: 1/2 경과 전 1/2, 그 뒤 0.
  select * into q from public.fn_refund_quote('zt-u3', null, false, '2026-06-13 10:00+09');
  perform pg_temp.expect_int('U3 1/2 전', q.refund_amount, 12500);
  select * into q from public.fn_refund_quote('zt-u3', null, false, '2026-06-20 10:00+09');
  perform pg_temp.expect_int('U3 1/2 뒤', q.refund_amount, 0);
end $$;

-- 패키지(zt-a 60,000 / zt-b 40,000, 판매가 80,000, 쿠폰 10,000)를 통째로 환불하면 구성마다 센 금액의 합이고 반환금은 빼지 않는다
-- (REV-01-2#6). 쿠폰 몫은 구성 개별 정가 비율이라 안분결제액은 42,000 / 28,000 이다.
do $$
declare
  p uuid; s uuid;
  q record;
begin
  p := pg_temp.mk_user('u4-p@t.local', 'user', 'parent');
  s := pg_temp.mk_user('u4-s@t.local', 'user', 'student');
  perform pg_temp.mk_order('zt-u4', p, s,
    '[{"slug":"zt-pack","list":100000,"price":80000}]', 30000, '2026-06-01 10:00+09');
  update public.program_access_grants set first_accessed_at = '2026-06-01 10:00+09'
   where order_id = 'zt-u4' and program_key = 'zt-a';
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  -- zt-a 개시 뒤 1/3 전: 42,000 x 2/3 = 28,000, zt-b 미개시 전액 28,000.
  select * into q from public.fn_refund_quote('zt-u4', null, false, '2026-06-09 10:00+09');
  perform pg_temp.expect_int('U4 패키지 통째 = 구성 합', q.refund_amount, 56000);
  perform pg_temp.expect_int('U4 반환금 차감 없음', q.bundle_return_amount, 0);
  perform pg_temp.expect_text('U4 구성별 판정', (q.lines -> 0 ->> 'policy_code'), 'mixed');
end $$;

-- ---------------------------------------------------------------------
-- REV-01-2#6, #10: 패키지의 구성(부여) 단위 환불
-- ---------------------------------------------------------------------
create function pg_temp.grant_of(p_order_id text, p_program text) returns uuid
language sql as $$
  select g.id from public.program_access_grants g
   where g.order_id = p_order_id and g.program_key = p_program;
$$;

do $$
declare
  q record;
  v_item bigint := pg_temp.item_id('zt-u4', 'zt-pack');
  v_a uuid := pg_temp.grant_of('zt-u4', 'zt-a');
  v_b uuid := pg_temp.grant_of('zt-u4', 'zt-b');
begin
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  select * into q from public.fn_refund_quote('zt-u4', array[v_item], false, '2026-06-09 10:00+09', array[v_b]);
  perform pg_temp.expect_int('U5 미개시 구성만: 안분결제액 전액', q.refund_amount, 28000);
  perform pg_temp.expect_text('U5 scope', q.scope, 'items');
  perform pg_temp.expect_int('U5 반환금 차감 없음', q.bundle_return_amount, 0);
  perform pg_temp.expect_bool('U5 쿠폰 복원 없음', q.coupon_restore, false);
  perform pg_temp.expect_text('U5 구성 판정', q.lines -> 0 ->> 'policy_code', 'before_start');

  select * into q from public.fn_refund_quote('zt-u4', array[v_item], false, '2026-06-09 10:00+09', array[v_a]);
  perform pg_temp.expect_int('U5 개시한 구성만: 안분결제액의 2/3', q.refund_amount, 28000);
  perform pg_temp.expect_text('U5 개시한 구성 판정', q.lines -> 0 ->> 'policy_code', 'period_tier');

  select * into q from public.fn_refund_quote('zt-u4', array[v_item], false, '2026-06-09 10:00+09', array[v_a, v_b]);
  perform pg_temp.expect_text('U5 구성 모두면 주문 전체', q.scope, 'order');
  perform pg_temp.expect_int('U5 구성 모두', q.refund_amount, 56000);

  begin
    perform * from public.fn_refund_quote('zt-u4', array[v_item], false, '2026-06-09 10:00+09',
                                          array[pg_temp.grant_of('zt-u2', 'zt-target')]);
    raise exception '[FAIL] U5 다른 주문의 구성이 거부되지 않았다';
  exception when sqlstate 'WC060' then
    raise notice '[PASS] U5 다른 주문의 구성 WC060';
  end;
  begin
    perform * from public.fn_refund_quote('zt-u4', array[v_item], false, '2026-06-09 10:00+09', '{}'::uuid[]);
    raise exception '[FAIL] U5 빈 구성 선택이 거부되지 않았다';
  exception when sqlstate 'WC060' then
    raise notice '[PASS] U5 빈 구성 선택 WC060';
  end;
end $$;

-- 수동처리 예약과 확정이 고른 구성의 이용권만 거둔다. 해지하지 않은 구성은 남는다(REV-01-2#10).
do $$
declare
  v_item bigint := pg_temp.item_id('zt-u4', 'zt-pack');
  v_a uuid := pg_temp.grant_of('zt-u4', 'zt-a');
  v_b uuid := pg_temp.grant_of('zt-u4', 'zt-b');
  v_row public.manual_refunds;
  v_ctx jsonb;
begin
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  v_ctx := public.fn_manual_refund_context('zt-u4');
  perform pg_temp.expect_int('U6 구성 둘', jsonb_array_length(v_ctx -> 'items' -> 0 -> 'components'), 2);

  begin
    perform public.fn_manual_refund_reserve('zt-u4', 'u6-other', 28000, 'spec', '2026-06-09', 'general', '카드취소',
      array[v_item], false, null, null, null, 'fp-u6-other', array[pg_temp.grant_of('zt-u2', 'zt-target')]);
    raise exception '[FAIL] U6 다른 주문의 구성 예약이 거부되지 않았다';
  exception when sqlstate 'WC150' then
    raise notice '[PASS] U6 다른 주문의 구성 예약 WC150';
  end;

  v_row := public.fn_manual_refund_reserve('zt-u4', 'u6', 28000, 'spec', '2026-06-09', 'general', '카드취소',
    array[v_item], false, null, null, null, 'fp-u6', array[v_b]);
  perform pg_temp.expect_text('U6 예약한 구성', v_row.grant_ids::text, array[v_b]::text);

  v_row := public.fn_manual_refund_finalize('u6', '{}'::jsonb);
  perform pg_temp.expect_text('U6 완료', v_row.status, 'completed');
  perform pg_temp.expect_bool('U6 고른 구성 회수',
    (select revoked_at is not null from public.program_access_grants where id = v_b), true);
  perform pg_temp.expect_bool('U6 남은 구성 유지',
    (select revoked_at is null from public.program_access_grants where id = v_a), true);
  perform pg_temp.expect_text('U6 주문은 결제 상태', (select status from public.orders where id = 'zt-u4'), 'paid');

  v_ctx := public.fn_manual_refund_context('zt-u4');
  perform pg_temp.expect_int('U6 거둔 구성은 목록에서 빠진다', jsonb_array_length(v_ctx -> 'items' -> 0 -> 'components'), 1);
  -- 항목을 다시 환불하면 남은 구성(zt-a, 안분 42,000 의 2/3)만 산정한다.
  perform pg_temp.expect_int('U6 남은 구성의 산정액',
    (select refund_amount from public.fn_refund_quote('zt-u4', array[v_item], false, '2026-06-09 10:00+09')), 28000);
end $$;

-- ---------------------------------------------------------------------
-- REV-01-2#6.9, #6.11, #6.12, #6.18, #6.19: 청약철회 제한, 1회권, 회차제, 7일 기산
-- ---------------------------------------------------------------------
create function pg_temp.pair(p_key text, out parent uuid, out student uuid)
language plpgsql as $$
begin
  parent := pg_temp.mk_user(p_key || '-p@t.local', 'user', 'parent');
  student := pg_temp.mk_user(p_key || '-s@t.local', 'user', 'student');
end $$;

do $$
declare
  u record;
  q record;
begin
  -- 공급 7일 안이라도 이용을 시작했으면 전액이 아니다.
  u := pg_temp.pair('r1');
  perform pg_temp.mk_order('zt-r1', u.parent, u.student,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-06-01 10:00+09');
  perform pg_temp.access_at('zt-r1', 'zt-goal-1m', '2026-06-01 11:00+09');
  -- 상담을 쓴 콜멘토 회차권은 7일 안에도 0원이다.
  u := pg_temp.pair('r2');
  perform pg_temp.mk_order('zt-r2', u.parent, u.student,
    '[{"slug":"zt-mentor-1","list":50000,"price":50000}]', 0, '2026-06-01 10:00+09');
  perform pg_temp.consume('zt-r2', 'zt-mentor-1', 1);
  -- 1회권: 이용 개시 뒤에는 철회할 수 없다.
  u := pg_temp.pair('r3');
  perform pg_temp.mk_order('zt-r3', u.parent, u.student,
    '[{"slug":"zt-suhaeng-1","list":3500,"price":3500}]', 0, '2026-08-04 10:00+09');
  -- 기간과 회차가 함께 붙은 3개월 6회: 2회 사용.
  u := pg_temp.pair('r4');
  perform pg_temp.mk_order('zt-r4', u.parent, u.student,
    '[{"slug":"zt-suhaeng-6","list":15000,"price":13500}]', 1500, '2026-06-01 10:00+09');
  perform pg_temp.consume('zt-r4', 'zt-suhaeng-6', 2);
  -- 회차 단가에 나머지가 생기는 6회 상품: 1회 사용.
  u := pg_temp.pair('r5');
  perform pg_temp.mk_order('zt-r5', u.parent, u.student,
    '[{"slug":"zt-suhaeng-6","list":10000,"price":10000}]', 0, '2026-06-01 10:00+09');
  perform pg_temp.consume('zt-r5', 'zt-suhaeng-6', 1);

  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  select * into q from public.fn_refund_quote('zt-r1', null, false, '2026-06-03 10:00+09');
  perform pg_temp.expect_bool('6.9 7일 안', q.within_withdrawal, true);
  perform pg_temp.expect_int('6.9 이용 시작 뒤에는 기간 비율만', q.refund_amount, 16667);
  select * into q from public.fn_refund_quote('zt-r2', null, false, '2026-06-03 10:00+09');
  perform pg_temp.expect_int('6.9 상담을 시작한 콜멘토', q.refund_amount, 0);
  perform pg_temp.expect_text('6.9 상담을 시작한 콜멘토 policy', q.policy_code, 'single_use_closed');

  -- 결제한 날에 30일을 더한 날까지 쓰고 그다음 날 0시에 끝난다(PRD-04#5.6).
  perform pg_temp.expect_text('6.11 1회권 유효기간 끝',
    (select (g.expires_at at time zone 'Asia/Seoul')::text
       from public.program_access_grants g where g.order_id = 'zt-r3'), '2026-09-04 00:00:00');
  select * into q from public.fn_refund_quote('zt-r3', null, false, '2026-08-20 10:00+09');
  perform pg_temp.expect_int('6.11 1회권 개시 전 전액', q.refund_amount, 3500);
  perform pg_temp.consume('zt-r3', 'zt-suhaeng-1', 1);
  select * into q from public.fn_refund_quote('zt-r3', null, false, '2026-08-20 10:00+09');
  perform pg_temp.expect_int('6.11 1회권 개시 뒤 0원', q.refund_amount, 0);
  perform pg_temp.expect_text('6.11 1회권 개시 뒤 policy', q.policy_code, 'single_use_closed');

  -- 이용기간의 절반이 지난 뒤라 기간 비율이면 0 이지만 회차제라 13,500 x 4/6.
  select * into q from public.fn_refund_quote('zt-r4', null, false, '2026-08-10 10:00+09');
  perform pg_temp.expect_int('6.12 기간과 회차는 회차제', q.refund_amount, 9000);
  perform pg_temp.expect_text('6.12 policy', q.policy_code, 'sessions_prorated');

  -- 총 납부금액 10,000 / 6회 x 남은 5회 = 8,333.33, 올림 8,334.
  select * into q from public.fn_refund_quote('zt-r5', null, false, '2026-06-20 10:00+09');
  perform pg_temp.expect_int('6.19 회차 단가 x 남은 회차(올림)', q.refund_amount, 8334);
end $$;

-- 같은 서비스의 남은 기간 뒤에 시작하는 이용권은 7일을 결제일이 아니라 이용 가능일부터 센다.
do $$
declare
  u record;
  q record;
begin
  u := pg_temp.pair('r6');
  perform pg_temp.mk_order('zt-r6a', u.parent, u.student,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-06-01 10:00+09');
  perform pg_temp.mk_order('zt-r6b', u.parent, u.student,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-06-02 10:00+09');
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  select * into q from public.fn_refund_quote('zt-r6b', null, false, '2026-07-05 10:00+09');
  perform pg_temp.expect_bool('6.18 결제 33일 뒤라도 공급 3일째면 7일 안', q.within_withdrawal, true);
  select * into q from public.fn_refund_quote('zt-r6b', null, false, '2026-07-10 10:00+09');
  perform pg_temp.expect_bool('6.18 공급 7일이 지나면 밖', q.within_withdrawal, false);
end $$;

-- ---------------------------------------------------------------------
-- REV-01-2#6.15, #6.16, #6.21, #6.25, #6.26: 실결제 기준, 올림, 쿠폰, 증정 구성, 재계산, 미개시 패키지
-- ---------------------------------------------------------------------
-- 구성 zt-a 60,000 / zt-b 40,000 에 개별 정가 0원 증정 구성 zt-c 를 더한 패키지. 판매가 80,000.
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days) values
  ('zt', 'spec', 'gift-pack', 'zt-gift-pack', 'zt-a', 100000, 80000, 1, null, null);
insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
select p.id, c.k, 1, null, null, c.price
  from public.products p, (values ('zt-a', 60000), ('zt-b', 40000), ('zt-c', 0)) as c(k, price)
 where p.slug = 'zt-gift-pack';

do $$
declare
  u record;
  q record;
begin
  -- 정가 25,000 상품에 5,000원 할인: 낸 돈 20,000.
  u := pg_temp.pair('r7');
  perform pg_temp.mk_order('zt-r7', u.parent, u.student,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 5000, '2026-06-01 10:00+09');
  -- 쿠폰을 쓴 미개시 주문. 7일이 지난 전액 환불은 청약철회가 아니다.
  u := pg_temp.pair('r8');
  perform pg_temp.mk_order('zt-r8', u.parent, u.student,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 5000, '2026-06-01 10:00+09');
  insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount)
  select c.id, u.parent, 'zt-r8', 5000 from public.coupons c where c.slug = 'zt-coupon-50k';
  -- 미개시 패키지(할인 30,000): 낸 돈 70,000.
  u := pg_temp.pair('r9');
  perform pg_temp.mk_order('zt-r9', u.parent, u.student,
    '[{"slug":"zt-pack","list":100000,"price":80000}]', 30000, '2026-06-01 10:00+09');
  -- 증정 구성이 있는 패키지. 증정 구성만 이용했다.
  u := pg_temp.pair('r10');
  perform pg_temp.mk_order('zt-r10', u.parent, u.student,
    '[{"slug":"zt-gift-pack","list":100000,"price":80000}]', 20000, '2026-06-01 10:00+09');
  update public.program_access_grants set first_accessed_at = '2026-06-01 11:00+09'
   where order_id = 'zt-r10' and program_key = 'zt-c';

  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  select * into q from public.fn_refund_quote('zt-r7', null, false, '2026-06-03 10:00+09');
  perform pg_temp.expect_int('6.15 쿠폰으로 깎인 금액은 돌려주지 않는다', q.refund_amount, 20000);
  -- 20,000 x 2/3 = 13,333.33, 올림 13,334(정가 기준이면 16,667, 반올림이면 13,333).
  perform pg_temp.access_at('zt-r7', 'zt-goal-1m', '2026-06-01 11:00+09');
  select * into q from public.fn_refund_quote('zt-r7', null, false, '2026-06-03 10:00+09');
  perform pg_temp.expect_int('6.16 실결제 기준 올림', q.refund_amount, 13334);

  select * into q from public.fn_refund_quote('zt-r8', null, false, '2026-06-20 10:00+09');
  perform pg_temp.expect_int('6.15 7일 뒤 미개시 전액', q.refund_amount, 20000);
  perform pg_temp.expect_bool('6.15 7일 뒤 전액 환불은 쿠폰을 되살리지 않는다', q.coupon_restore, false);

  select * into q from public.fn_refund_quote('zt-r9', null, false, '2026-06-12 10:00+09');
  perform pg_temp.expect_int('6.26 이용을 시작한 구성이 없는 패키지는 결제금액 전액', q.refund_amount, 70000);
  perform pg_temp.expect_bool('6.26 7일 밖', q.within_withdrawal, false);

  -- 증정 구성을 이용해도 유상 구성은 미개시라 낸 돈 80,000 전액이다.
  select * into q from public.fn_refund_quote('zt-r10', null, false, '2026-06-20 10:00+09');
  perform pg_temp.expect_int('6.21 증정 구성은 계산에서 빠진다', q.refund_amount, 80000);
  perform pg_temp.expect_text('6.21 증정 구성을 이용해도 판정은 미개시', q.policy_code, 'before_start');
  perform pg_temp.expect_int('6.21 증정 구성은 환불 구성 목록에 없다',
    jsonb_array_length(public.fn_manual_refund_context('zt-r10') -> 'items' -> 0 -> 'components'), 2);
  perform pg_temp.expect_int('6.21 증정 구성의 이용권은 있다',
    (select count(*) from public.program_access_grants g
      where g.order_id = 'zt-r10' and g.program_key = 'zt-c' and g.paid_amount = 0), 1);
end $$;

-- 부분 환불 완료는 쓴 쿠폰을 되살리지 않는다.
do $$
declare
  u record;
  r public.refund_requests;
begin
  u := pg_temp.pair('r11');
  perform pg_temp.mk_order('zt-r11', u.parent, u.student,
    '[{"slug":"zt-pa","list":100000,"price":80000},{"slug":"zt-pb","list":100000,"price":80000}]',
    90000, now() - interval '1 hour');
  insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount)
  select c.id, u.parent, 'zt-r11', 50000 from public.coupons c where c.slug = 'zt-coupon-50k';

  perform pg_temp.as_user(u.parent);
  r := public.fn_request_refund('zt-r11', 'spec', null, null, null, array[pg_temp.item_id('zt-r11', 'zt-pa')]);
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));
  perform pg_temp.approve(r.id);
  r := public.fn_complete_refund(r.id, 'spec 부분 완료');
  perform pg_temp.expect_text('6.15 부분 환불 완료', r.status, 'completed');
  perform pg_temp.expect_bool('6.15 부분 환불은 쿠폰을 되살리지 않는다',
    (select cr.voided_at is null from public.coupon_redemptions cr where cr.order_id = 'zt-r11'), true);
end $$;

-- 이용권을 거두지 않은 금액 환불은 약관 계산에서 빼지 않고, 최대 환불 금액으로만 줄인다.
do $$
declare
  u record;
  q record;
begin
  u := pg_temp.pair('r12');
  perform pg_temp.mk_order('zt-r12', u.parent, u.student,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 0, '2026-06-01 10:00+09');
  insert into public.manual_refunds (order_id, payer_user_id, amount, reason, request_date,
    refund_kind, refund_method, status, window_key, request_fingerprint, completed_at)
  values ('zt-r12', u.parent, 3000, 'spec 금액만', '2026-06-02',
    'general', '카드취소', 'completed', 'r12', 'fp-r12', now());
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));

  select * into q from public.fn_refund_quote('zt-r12', null, false, '2026-06-03 10:00+09');
  perform pg_temp.expect_int('6.25 최대 환불 금액으로 줄인다', q.refund_amount, 22000);
  perform pg_temp.access_at('zt-r12', 'zt-goal-1m', '2026-06-01 11:00+09');
  select * into q from public.fn_refund_quote('zt-r12', null, false, '2026-06-03 10:00+09');
  perform pg_temp.expect_int('6.25 금액 환불은 계산에서 빼지 않는다', q.refund_amount, 16667);
end $$;

-- ---------------------------------------------------------------------
-- REV-01-2#10.6: 패키지 전체 환불은 증정 구성을 포함해 모든 구성의 이용권을 거둔다
-- ---------------------------------------------------------------------
-- 수동처리 요청일은 결제자 시간대의 오늘이다. current_date(UTC)는 날이 갈리는 시각에 결제일보다 앞설 수 있다.
create function pg_temp.payer_today(p_order_id text) returns date
language sql as $$
  select public.fn_local_date(now(), p.time_zone)
    from public.orders o join public.profiles p on p.id = o.user_id
   where o.id = p_order_id;
$$;

create function pg_temp.live_grants(p_order_id text) returns bigint
language sql as $$
  select count(*) from public.program_access_grants g
   where g.order_id = p_order_id and g.revoked_at is null;
$$;

do $$
declare
  u record;
  r public.refund_requests;
  v_admin uuid := (select id from public.profiles where email = 'admin@t.local');
begin
  -- 온라인 신청
  u := pg_temp.pair('r13');
  perform pg_temp.mk_order('zt-r13', u.parent, u.student,
    '[{"slug":"zt-gift-pack","list":100000,"price":80000}]', 20000, now() - interval '1 hour');
  perform pg_temp.expect_int('10.6 증정 포함 부여 3개', pg_temp.live_grants('zt-r13'), 3);
  perform pg_temp.as_user(u.parent);
  r := public.fn_request_refund('zt-r13', 'spec 신청 사유', null, null, null, null);
  perform pg_temp.as_user(v_admin);
  perform pg_temp.approve(r.id);
  r := public.fn_complete_refund(r.id);
  perform pg_temp.expect_int('10.6 온라인 패키지 전체 환불은 모두 거둔다', pg_temp.live_grants('zt-r13'), 0);

  -- 수동처리. 구성을 빼지 않으면 화면은 구성 id 를 보내지 않는다.
  u := pg_temp.pair('r14');
  perform pg_temp.mk_order('zt-r14', u.parent, u.student,
    '[{"slug":"zt-gift-pack","list":100000,"price":80000}]', 20000, now() - interval '1 hour');
  perform public.fn_manual_refund_reserve('zt-r14', 'r14', 80000, 'spec', pg_temp.payer_today('zt-r14'), 'general', '카드취소',
    array[pg_temp.item_id('zt-r14', 'zt-gift-pack')], false, null, null, null, 'fp-r14');
  perform public.fn_manual_refund_finalize('r14', '{}'::jsonb);
  perform pg_temp.expect_int('10.6 수동 패키지 전체 환불은 모두 거둔다', pg_temp.live_grants('zt-r14'), 0);
end $$;

-- ---------------------------------------------------------------------
-- REV-01-2#5.10: 환불 금액 조정은 보고되는 매출 숫자를 바꾸지 않는다
-- ---------------------------------------------------------------------
create function pg_temp.sales(p_order_id text) returns text
language sql as $$
  select concat_ws('/', o.list_amount, o.discount_amount, o.amount,
                   v.list_amount, v.discount_amount, v.paid_amount,
                   (select count(*) from public.sale_adjustments a where a.order_item_id = v.order_item_id))
    from public.orders o
    join public.admin_revenue_items v on v.order_id = o.id
   where o.id = p_order_id;
$$;

do $$
declare
  u record;
begin
  u := pg_temp.pair('r15');
  perform pg_temp.mk_order('zt-r15', u.parent, u.student,
    '[{"slug":"zt-goal-1m","list":25000,"price":25000}]', 5000, now() - interval '1 hour');
  perform pg_temp.as_user((select id from public.profiles where email = 'admin@t.local'));
  perform pg_temp.expect_text('5.10 환불 전 매출', pg_temp.sales('zt-r15'), '25000/5000/20000/25000/5000/20000/0');

  perform public.fn_manual_refund_reserve('zt-r15', 'r15', 7000, 'spec 조정 사유', pg_temp.payer_today('zt-r15'), 'general', '카드취소',
    array[pg_temp.item_id('zt-r15', 'zt-goal-1m')], true, null, null, null, 'fp-r15');
  perform public.fn_manual_refund_finalize('r15', '{}'::jsonb);
  perform pg_temp.expect_int('5.10 조정한 환불 금액이 대장에 오른다',
    (select l.refund_amount from public.admin_refund_ledger l where l.order_id = 'zt-r15'), 7000);
  perform pg_temp.expect_text('5.10 환불 뒤 매출 숫자는 그대로', pg_temp.sales('zt-r15'), '25000/5000/20000/25000/5000/20000/0');
end $$;

-- ---------------------------------------------------------------------
-- REV-01-2#5.8: 처리 사유는 환불 기록과 함께 남고, 기록을 지우는 길이 없다(5년 이상 보존)
-- ---------------------------------------------------------------------
do $$
declare
  v_id bigint;
begin
  perform pg_temp.expect_text('5.8 수동처리 사유 보존',
    (select reason from public.manual_refunds where window_key = 'r15'), 'spec 조정 사유');
  select id into v_id from public.refund_requests where order_id = 'zt-r13';
  perform pg_temp.expect_text('5.8 신청 사유는 완료 뒤에도 남는다',
    (select concat_ws('/', status, reason) from public.refund_requests where id = v_id), 'completed/spec 신청 사유');

  -- 주문이나 회원을 지워도 환불 기록이 따라 지워지지 않는다.
  perform pg_temp.expect_int('5.8 환불 기록을 함께 지우는 외래 키 없음',
    (select count(*) from pg_constraint c
      where c.contype = 'f' and c.confdeltype = 'c'
        and c.conrelid in ('public.manual_refunds'::regclass, 'public.refund_requests'::regclass)), 0);
  perform pg_temp.expect_int('5.8 환불 기록이 남은 주문은 지우지 못한다',
    (select count(*) from pg_constraint c
      where c.contype = 'f' and c.confdeltype in ('a', 'r') and c.confrelid = 'public.orders'::regclass
        and c.conrelid in ('public.manual_refunds'::regclass, 'public.refund_requests'::regclass)), 2);
  perform pg_temp.expect_int('5.8 환불 기록을 지우는 DB 함수 없음',
    (select count(*) from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.prosrc ~* 'delete\s+from\s+(public\.)?"?(manual_refunds|refund_requests)'), 0);

  -- 관리자 계정으로도 직접 지우지 못한다.
  set local role authenticated;
  begin
    delete from public.manual_refunds where window_key = 'r15';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.refund_requests where id = v_id;
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform pg_temp.expect_int('5.8 관리자 삭제 뒤에도 남는다',
    (select count(*) from public.manual_refunds where window_key = 'r15')
    + (select count(*) from public.refund_requests where id = v_id), 2);
end $$;

do $$ begin raise notice '=== refund-quote-ver10.spec: 전체 통과 ==='; end $$;

rollback;
