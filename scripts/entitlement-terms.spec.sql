-- =====================================================================
-- 판매 시점 스냅숏과 이용권 기간 SQL 스펙
-- 정본: 어드민 PRD-03#4.3, PRD-04#5.6, 10.5, 10.6, 10.7, 10.9, PRD-02#8.6
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/entitlement-terms.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터져 psql 이 비정상 종료한다.
-- 시각은 구매자 시간대(Asia/Seoul)의 벽시계로 적어 비교한다.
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

-- 학생 본인 결제 주문의 구매자 겸 학생.
create function pg_temp.mk_student(p_tag text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_tag || '@entitlement-spec.test', 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_tag, 'user', 'student', p_tag || '@entitlement-spec.test', 'Asia/Seoul')
  on conflict (id) do update set member_type = 'student', time_zone = 'Asia/Seoul';
  update public.profiles set birth_date = '2000-01-01' where id = v_id;
  return v_id;
end $$;

-- 결제 완료 주문과 상품 줄. p_slugs 의 상품을 한 줄씩 넣는다. p_amount 는 실제 결제액(null 이면 판매가 합).
create function pg_temp.mk_order(p_order_id text, p_user uuid, p_slugs text[], p_amount int default null) returns void
language plpgsql as $$
declare
  v_sum int;
begin
  select sum(price) into v_sum from public.products where slug = any(p_slugs);
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount,
    customer_email, paid_at, created_at, student_profile_id,
    approval_status, approval_method, requested_at, responded_at
  ) values (
    p_order_id, p_user, 'paid', p_order_id, v_sum, v_sum - coalesce(p_amount, v_sum), coalesce(p_amount, v_sum),
    'spec@test.local', now(), now(), p_user, 'approved', 'self', now(), now()
  );
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  select p_order_id, p.slug, p.service_key, p.name, p.list_price, p.price, 1, p.id
    from unnest(p_slugs) with ordinality as s(slug, n)
    join public.products p on p.slug = s.slug
   order by s.n;
end $$;

-- p_paid 는 서울 벽시계.
create function pg_temp.grant_order(p_order_id text, p_paid timestamp) returns jsonb
language sql as $$
  select public.fn_grant_program_access_for_order(o.id, o.user_id, p_paid at time zone 'Asia/Seoul')
    from public.orders o where o.id = p_order_id
$$;

create function pg_temp.seoul(p_at timestamptz) returns text
language sql as $$
  select coalesce(to_char(p_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI'), 'none')
$$;

-- 주문의 한 서비스 부여를 "개월/회차 시작~끝" 으로 적는다.
create function pg_temp.grant_of(p_order_id text, p_key text) returns text
language sql as $$
  select coalesce((
    select format('%s/%s %s~%s', coalesce(g.granted_months::text, '-'), coalesce(g.granted_sessions::text, '-'),
                  pg_temp.seoul(g.starts_at), pg_temp.seoul(g.expires_at))
      from public.program_access_grants g
     where g.order_id = p_order_id and g.program_key = p_key and g.revoked_at is null), 'no grant')
$$;

-- ---------------------------------------------------------------------
-- 픽스처
-- ---------------------------------------------------------------------
create temp table ent_student (k text primary key, v uuid);

insert into public.programs (program_key, name)
select k, k from unnest(array['ent-a', 'ent-b', 'ent-c']) k
on conflict (program_key) do nothing;

insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('zb', 'spec', 'ent month',   'ent-month',   'ent-a', 25000, 25000, 1,    null, null),
  ('zb', 'spec', 'ent pack',    'ent-pack',    'ent-a', 60000, 60000, 1,    null, null);
insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
select p.id, c.k, 1, null, null, c.price
  from public.products p, (values ('ent-a', 50000), ('ent-b', 30000)) as c(k, price)
 where p.slug = 'ent-pack';

-- ---------------------------------------------------------------------
-- PRD-03#4.3 이미 산 사람은 산 때의 기간, 횟수, 구성을 그대로 쓴다
-- ---------------------------------------------------------------------
select pg_temp.mk_order('ent-snap-1', pg_temp.mk_student('snap1'), array['ent-month']);
select pg_temp.mk_order('ent-snap-2', pg_temp.mk_student('snap2'), array['ent-pack']);
-- 주문 뒤에 상품과 패키지 구성을 고친다.
update public.products set duration_months = 3 where slug = 'ent-month';
delete from public.bundle_items
 where program_key = 'ent-b' and product_id = (select id from public.products where slug = 'ent-pack');
update public.bundle_items set duration_months = 6
 where product_id = (select id from public.products where slug = 'ent-pack');
select pg_temp.grant_order('ent-snap-1', '2026-01-15 10:00');
select pg_temp.grant_order('ent-snap-2', '2026-01-15 10:00');
update public.products set duration_months = 1 where slug = 'ent-month';
select pg_temp.expect_text('PRD-03#4.3 단일 상품: 산 때의 개월', 
  (select granted_months::text from public.program_access_grants where order_id = 'ent-snap-1'), '1');
select pg_temp.expect_text('PRD-03#4.3 패키지: 산 때의 구성과 개월',
  (select string_agg(program_key || ':' || granted_months, ',' order by program_key)
     from public.program_access_grants where order_id = 'ent-snap-2'), 'ent-a:1,ent-b:1');

-- ---------------------------------------------------------------------
-- PRD-03#4.2 팔린 상품의 가격, 횟수를 고치면 고친 값은 그 뒤에 사는 사람에게만 쓴다.
-- ---------------------------------------------------------------------
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values ('zb', 'spec', 'ent edit count', 'ent-edit-count', 'ent-c', 10000, 10000, null, 5, null);
select pg_temp.mk_order('ent-edit-old', pg_temp.mk_student('edit-old'), array['ent-edit-count']);
update public.products set list_price = 20000, price = 18000, session_quota = 9 where slug = 'ent-edit-count';
select pg_temp.mk_order('ent-edit-new', pg_temp.mk_student('edit-new'), array['ent-edit-count']);
select pg_temp.grant_order('ent-edit-old', '2026-01-15 10:00');
select pg_temp.grant_order('ent-edit-new', '2026-01-15 10:00');
select pg_temp.expect_text('PRD-03#4.2 먼저 산 주문과 뒤에 산 주문의 가격, 횟수',
  (select string_agg(i.order_id || ':' || i.price || '/' || g.granted_sessions, ',' order by i.order_id desc)
     from public.order_items i
     join public.program_access_grants g on g.order_id = i.order_id
    where i.order_id in ('ent-edit-old', 'ent-edit-new')),
  'ent-edit-old:10000/5,ent-edit-new:18000/9');

-- ---------------------------------------------------------------------
-- PRD-04#10.9 실제 결제액을 구성마다 개별 정가 비율로 나누고 1원 밑은 올린다. 증정은 0원이다.
-- ---------------------------------------------------------------------
create function pg_temp.paid_of(p_order_id text) returns text
language sql as $$
  select string_agg(program_key || ':' || paid_amount, ',' order by program_key)
    from public.program_access_grants where order_id = p_order_id and revoked_at is null
$$;

insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('zb', 'spec', 'ent gift pack', 'ent-gift', 'ent-a', 80000, 50001, 1,    null, null),
  ('zb', 'spec', 'ent big pack',  'ent-big',  'ent-a', 90000, 78000, 1,    null, null),
  ('zb', 'spec', 'ent single',    'ent-single', 'ent-c', 3500, 3000, null, 1,    30);
insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
select p.id, c.k, 1, null, null, c.price
  from public.products p
  join (values ('ent-gift', 'ent-a', 50000), ('ent-gift', 'ent-b', 30000), ('ent-gift', 'ent-c', 0),
               ('ent-big', 'ent-a', 50000), ('ent-big', 'ent-b', 30000)) as c(slug, k, price)
    on c.slug = p.slug;

select pg_temp.mk_order('ent-split-1', pg_temp.mk_student('split1'), array['ent-gift']);
select pg_temp.grant_order('ent-split-1', '2026-01-15 10:00');
select pg_temp.expect_text('PRD-04#10.9 패키지: 개별 정가 비율, 1원 올림, 증정 0원',
  pg_temp.paid_of('ent-split-1'), 'ent-a:31251,ent-b:18751,ent-c:0');

-- 쿠폰 주문: 판매가 합 81,000원에 결제액 78,500원이면 쿠폰 할인액은 2,500원이다. 패키지 줄의 개별 정가는 구성의 합 80,000원,
-- 단일 상품 줄은 3,500원이라 쿠폰 몫은 내림해 2,395원 / 104원이다. 줄 결제액은 75,605원 / 2,896원(합 78,501원, 1원은 회사 부담)이다.
select pg_temp.mk_order('ent-split-2', pg_temp.mk_student('split2'), array['ent-big', 'ent-single'], 78500);
select pg_temp.grant_order('ent-split-2', '2026-01-15 10:00');
select pg_temp.expect_text('PRD-04#10.9 쿠폰 주문: 쿠폰 할인액만 줄의 개별 정가로 나눠 줄 몫을 내리고, 줄 결제액을 구성으로 나눈다',
  pg_temp.paid_of('ent-split-2'), 'ent-a:47254,ent-b:28352,ent-c:2896');

-- 패키지 줄 하나에 쿠폰이 붙으면 쿠폰 할인액 전부가 그 줄의 몫이라 결제액 78,500원을 구성의 개별 정가로 나눈다.
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('zb', 'spec', 'ent trio', 'ent-trio', 'ent-a', 83500, 80000, 1, null, null);
insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
select p.id, c.k, 1, null, null, c.price
  from public.products p, (values ('ent-a', 50000), ('ent-b', 30000), ('ent-c', 3500)) as c(k, price)
 where p.slug = 'ent-trio';
select pg_temp.mk_order('ent-split-5', pg_temp.mk_student('split5'), array['ent-trio'], 78500);
select pg_temp.grant_order('ent-split-5', '2026-01-15 10:00');
select pg_temp.expect_text('PRD-04#10.9 패키지 한 줄에 쿠폰: 결제액을 구성의 개별 정가로 나눈다',
  pg_temp.paid_of('ent-split-5'), 'ent-a:47006,ent-b:28204,ent-c:3291');

-- 증정 구성(개별 정가 0원)은 쿠폰이 붙어도 0원이다.
select pg_temp.mk_order('ent-split-6', pg_temp.mk_student('split6'), array['ent-gift'], 50000);
select pg_temp.grant_order('ent-split-6', '2026-01-15 10:00');
select pg_temp.expect_text('PRD-04#10.9 쿠폰이 붙은 패키지: 증정은 0원',
  pg_temp.paid_of('ent-split-6'), 'ent-a:31250,ent-b:18750,ent-c:0');

-- 쿠폰이 없으면 줄마다 그 줄의 결제액을 나눈다.
select pg_temp.mk_order('ent-split-3', pg_temp.mk_student('split3'), array['ent-big', 'ent-single']);
select pg_temp.grant_order('ent-split-3', '2026-01-15 10:00');
select pg_temp.expect_text('PRD-04#10.9 쿠폰 없음: 줄 결제액을 나눈다',
  pg_temp.paid_of('ent-split-3'), 'ent-a:48750,ent-b:29250,ent-c:3000');

-- ---------------------------------------------------------------------
-- PRD-04#5.6 이용권은 남은 기간과 상관없이 결제한 날에 시작해, 결제한 날에 30일을 더한 날까지 쓴다.
-- ---------------------------------------------------------------------
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values ('zb', 'spec', 'ent pass', 'ent-pass', 'ent-a', 3500, 3500, null, 1, 30);

insert into pg_temp.ent_student values ('pass', pg_temp.mk_student('pass'));
select pg_temp.mk_order('ent-pass-0', (select v from ent_student where k = 'pass'), array['ent-month']);
select pg_temp.grant_order('ent-pass-0', '2026-01-15 10:00');
select pg_temp.mk_order('ent-pass-1', (select v from ent_student where k = 'pass'), array['ent-pass']);
select pg_temp.grant_order('ent-pass-1', '2026-01-20 23:30');
select pg_temp.expect_text('PRD-04#5.6 이용권: 결제한 날 시작, 30일 뒤 날까지',
  pg_temp.grant_of('ent-pass-1', 'ent-a'), '-/1 2026-01-20 00:00~2026-02-20 00:00');

-- 새 규칙은 새 주문부터다. 스냅숏이 없는 옛 주문은 남은 기간 뒤에 시작하던 대로 둔다.
insert into pg_temp.ent_student values ('old', pg_temp.mk_student('old'));
select pg_temp.mk_order('ent-old-0', (select v from ent_student where k = 'old'), array['ent-month']);
select pg_temp.mk_order('ent-old-1', (select v from ent_student where k = 'old'), array['ent-pass']);
update public.order_items set entitlement_snapshot = null where order_id in ('ent-old-0', 'ent-old-1');
select pg_temp.grant_order('ent-old-0', '2026-01-15 10:00');
select pg_temp.grant_order('ent-old-1', '2026-01-20 10:00');
select pg_temp.expect_text('옛 주문: 남은 기간 뒤에 시작하고 시작일에 일수를 더한다',
  pg_temp.grant_of('ent-old-1', 'ent-a'), '-/1 2026-02-15 00:00~2026-03-17 00:00');

-- ---------------------------------------------------------------------
-- PRD-04#10.6 개월은 달력의 달로 센다. 결제한 날에 시작하면 그다음 날부터, 기다렸다 0시에 시작하면 그날부터 센다.
-- ---------------------------------------------------------------------
-- 한 달 상품 하나를 p_paid 에 산 새 학생의 부여.
create function pg_temp.month_bought(p_tag text, p_paid timestamp) returns text
language plpgsql as $$
begin
  perform pg_temp.mk_order(p_tag, pg_temp.mk_student(p_tag), array['ent-month']);
  perform pg_temp.grant_order(p_tag, p_paid);
  return pg_temp.grant_of(p_tag, 'ent-a');
end $$;

select pg_temp.expect_text('PRD-04#10.6 1월 15일 결제 1개월은 2월 15일까지',
  pg_temp.month_bought('ent-m15', '2026-01-15 23:30'), '1/- 2026-01-15 00:00~2026-02-16 00:00');
select pg_temp.expect_text('PRD-04#10.6 끝 달에 같은 날이 없으면 말일까지',
  pg_temp.month_bought('ent-m30', '2026-01-30 10:00'), '1/- 2026-01-30 00:00~2026-03-01 00:00');

-- p_until(0시)까지 남은 이용기간이 있는 학생이 p_paid 에 한 달 상품을 산 부여.
create function pg_temp.month_after(p_tag text, p_until timestamp, p_paid timestamp) returns text
language plpgsql as $$
declare
  v_user uuid := pg_temp.mk_student(p_tag);
begin
  insert into public.program_access_grants
    (profile_id, program_key, granted_by, granted_by_actor, granted_months, paid_amount, starts_at, expires_at)
  values (v_user, 'ent-a', 'admin', v_user, 1, 0,
          (p_until - interval '1 month') at time zone 'Asia/Seoul', p_until at time zone 'Asia/Seoul');
  perform pg_temp.mk_order(p_tag, v_user, array['ent-month']);
  perform pg_temp.grant_order(p_tag, p_paid);
  return pg_temp.grant_of(p_tag, 'ent-a');
end $$;

select pg_temp.expect_text('PRD-04#10.6 1월 15일 0시에 시작하는 1개월은 2월 14일까지',
  pg_temp.month_after('ent-d15', '2026-01-15 00:00', '2026-01-10 10:00'), '1/- 2026-01-15 00:00~2026-02-15 00:00');
select pg_temp.expect_text('PRD-04#10.6 1월 31일 0시에 시작하는 1개월은 2월 말일까지',
  pg_temp.month_after('ent-d31', '2026-01-31 00:00', '2026-01-10 10:00'), '1/- 2026-01-31 00:00~2026-03-01 00:00');

-- ---------------------------------------------------------------------
-- PRD-04#10.5 이용기간만 있는 구성은 같은 서비스의 남은 기간 뒤에, 이용기간과 횟수가 함께 있는 구성은 결제한 날에 시작한다.
-- ---------------------------------------------------------------------
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values ('za', 'spec', 'ent count', 'ent-count', 'ent-a', 15000, 15000, 1, 2, null);

insert into pg_temp.ent_student values ('count', pg_temp.mk_student('count'));
select pg_temp.mk_order('ent-count-0', (select v from ent_student where k = 'count'), array['ent-month']);
select pg_temp.grant_order('ent-count-0', '2026-01-15 10:00');
select pg_temp.mk_order('ent-count-1', (select v from ent_student where k = 'count'), array['ent-count']);
select pg_temp.grant_order('ent-count-1', '2026-01-20 10:00');
select pg_temp.expect_text('PRD-04#10.5 기간과 횟수가 함께 있는 구성은 남은 기간과 상관없이 결제한 날에 시작한다',
  pg_temp.grant_of('ent-count-1', 'ent-a'), '1/2 2026-01-20 00:00~2026-02-21 00:00');

select pg_temp.mk_order('ent-count-2', (select v from ent_student where k = 'pass'), array['ent-month']);
update public.program_access_grants set revoked_at = now(), revoke_reason = 'spec'
 where order_id = 'ent-pass-0';
select pg_temp.grant_order('ent-count-2', '2026-01-25 10:00');
select pg_temp.expect_text('PRD-04#10.5 기간만 있는 구성은 남은 이용권 유효기간이 끝난 때부터',
  pg_temp.grant_of('ent-count-2', 'ent-a'), '1/- 2026-02-20 00:00~2026-03-20 00:00');

-- ---------------------------------------------------------------------
-- PRD-04#10.7 기간과 횟수 구성은 달력의 이용기간 끝과 결제일에 30일을 더한 날 중 늦은 날 안에 시작해야 한다.
-- ---------------------------------------------------------------------
insert into pg_temp.ent_student values ('late', pg_temp.mk_student('late'));
select pg_temp.mk_order('ent-late-0', (select v from ent_student where k = 'late'), array['ent-count']);
select pg_temp.grant_order('ent-late-0', '2026-01-31 10:00');
-- 달력의 1개월은 2월 말일까지, 결제일에 30일을 더한 날은 3월 2일이다.
select pg_temp.expect_text('PRD-04#10.7 시작 기한은 늦은 날',
  pg_temp.grant_of('ent-late-0', 'ent-a'), '1/2 2026-01-31 00:00~2026-03-03 00:00');

-- PRD-04#10.5 이용기간만 있는 구성은 기간과 횟수 구성이 달력의 이용기간 끝에 끝난 것으로 센다.
select pg_temp.mk_order('ent-late-1', (select v from ent_student where k = 'late'), array['ent-month']);
select pg_temp.grant_order('ent-late-1', '2026-02-10 10:00');
select pg_temp.expect_text('PRD-04#10.5 기간만 있는 구성은 달력의 이용기간 끝부터',
  pg_temp.grant_of('ent-late-1', 'ent-a'), '1/- 2026-03-01 00:00~2026-04-01 00:00');

-- 회차를 쓰거나 되돌린 원장 한 줄을 p_at(서울 벽시계)에 남긴다. 되돌림이면 p_reversal_of 에 원래 줄을 준다.
create function pg_temp.use_session(p_order_id text, p_at timestamp, p_reversal_of uuid default null) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.performance_credit_ledger
    (profile_id, grant_id, delta, source_kind, reversal_of, created_at, reason)
  select g.profile_id, g.id, case when p_reversal_of is null then -1 else 1 end, 'growth_report',
         p_reversal_of, p_at at time zone 'Asia/Seoul', 'spec'
    from public.program_access_grants g
   where g.order_id = p_order_id and g.program_key = 'ent-a'
  returning id into v_id;
  return v_id;
end $$;

-- 시작 기한 안에 시작하면 남은 횟수를 다 쓸 때까지 끝나는 날이 없다.
create temp table ent_use as select pg_temp.use_session('ent-late-0', '2026-03-02 12:00') as id;
select pg_temp.expect_text('PRD-04#10.7 기한 안에 시작하면 끝나는 날이 없다',
  pg_temp.grant_of('ent-late-0', 'ent-a'), '1/2 2026-01-31 00:00~none');

-- 시작이 되돌려지면 시작 기한이 돌아온다.
select pg_temp.use_session('ent-late-0', '2026-03-02 12:01', (select id from ent_use));
select pg_temp.expect_text('PRD-04#10.7 되돌려 시작하지 않은 것이 되면 기한이 돌아온다',
  pg_temp.grant_of('ent-late-0', 'ent-a'), '1/2 2026-01-31 00:00~2026-03-03 00:00');

-- 기한 전에 다 써도 원래 끝보다 일찍 닫지 않는다. 기한 뒤에 다 쓰면 그때 끝난다.
select pg_temp.use_session('ent-late-0', '2026-03-02 13:00');
select pg_temp.use_session('ent-late-0', '2026-03-02 14:00');
select pg_temp.expect_text('PRD-04#10.7 기한 전에 다 쓰면 기한에 끝난다',
  pg_temp.grant_of('ent-late-0', 'ent-a'), '1/2 2026-01-31 00:00~2026-03-03 00:00');

insert into pg_temp.ent_student values ('open', pg_temp.mk_student('open'));
select pg_temp.mk_order('ent-open-0', (select v from ent_student where k = 'open'), array['ent-count']);
select pg_temp.grant_order('ent-open-0', '2026-01-31 10:00');
select pg_temp.use_session('ent-open-0', '2026-02-01 10:00');
select pg_temp.use_session('ent-open-0', '2026-06-01 10:00');
select pg_temp.expect_text('PRD-04#10.7 남은 횟수를 다 쓰면 끝난다',
  pg_temp.grant_of('ent-open-0', 'ent-a'), '1/2 2026-01-31 00:00~2026-06-01 10:00');
select pg_temp.expect_text('PRD-04#10.7 접근 캐시도 같은 끝을 가진다',
  (select pg_temp.seoul(pa.expires_at) from public.program_access pa
    where pa.id = (select v from ent_student where k = 'open') and pa.program_key = 'ent-a'),
  '2026-06-01 10:00');

-- ---------------------------------------------------------------------
-- PRD-02#8.6 이용권 유효기간은 30일이다. 다른 값은 약관을 먼저 고쳐야 한다.
-- ---------------------------------------------------------------------
create function pg_temp.expect_refused(p_name text, p_sql text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise exception '[FAIL] %: 저장됐다', p_name;
exception when check_violation then
  null;
end $$;

select pg_temp.expect_refused('PRD-02#8.6 상품의 이용권 유효기간',
  $q$update public.products set validity_days = 31 where slug = 'ent-pass'$q$);
select pg_temp.expect_refused('PRD-02#8.6 패키지 구성의 이용권 유효기간',
  $q$update public.bundle_items set validity_days = 60 where program_key = 'ent-b'$q$);

-- 결제한 날은 구매자 시간대의 날이다. 뉴욕 11월 22일 22시 결제 1개월은 그곳의 12월 22일까지 쓴다.
insert into pg_temp.ent_student values ('ny', pg_temp.mk_student('ny'));
update public.profiles set time_zone = 'America/New_York'
 where id = (select v from ent_student where k = 'ny');
select pg_temp.mk_order('ent-ny', (select v from ent_student where k = 'ny'), array['ent-month']);
select public.fn_grant_program_access_for_order(
  'ent-ny', (select v from ent_student where k = 'ny'), '2026-11-23T03:00:00Z');
select pg_temp.expect_text('PRD-04#10.6 구매자 시간대의 날',
  (select (g.starts_at at time zone 'UTC')::text || '~' || (g.expires_at at time zone 'UTC')::text
     from public.program_access_grants g where g.order_id = 'ent-ny'),
  '2026-11-22 05:00:00~2026-12-23 05:00:00');

-- ---------------------------------------------------------------------
-- PRD-04#5.6, 10.6 결제 전 미리보기는 부여와 같은 시작과 끝을 낸다. 같은 서비스가 한 주문에 두 번 있으면 뒤의 것이 이어진다.
-- ---------------------------------------------------------------------
create function pg_temp.preview_of(p_order_id text, p_paid timestamp, p_slugs text[] default null) returns text
language sql as $$
  select string_agg(w.program_key || ' ' || pg_temp.seoul(w.starts_at) || '~' || pg_temp.seoul(w.expires_at), ', '
                    order by w.program_key, w.starts_at, w.expires_at)
    from public.fn_entitlement_preview(
           p_order_id, 'Asia/Seoul',
           (select array_agg(p.id order by s.n)
              from unnest(p_slugs) with ordinality as s(slug, n)
              join public.products p on p.slug = s.slug),
           p_paid at time zone 'Asia/Seoul') w
$$;

create function pg_temp.grants_of(p_order_id text) returns text
language sql as $$
  select string_agg(program_key || ' ' || pg_temp.seoul(starts_at) || '~' || pg_temp.seoul(expires_at), ', '
                    order by program_key, starts_at, expires_at)
    from public.program_access_grants where order_id = p_order_id and revoked_at is null
$$;

insert into pg_temp.ent_student values ('preview', pg_temp.mk_student('preview'));
select pg_temp.mk_order('ent-prev-1', (select v from ent_student where k = 'preview'), array['ent-big', 'ent-month', 'ent-pass']);
select pg_temp.expect_text('PRD-04#10.6 미리보기: 주문 줄의 시작과 끝',
  pg_temp.preview_of('ent-prev-1', '2026-01-15 10:00'),
  'ent-a 2026-01-15 00:00~2026-02-15 00:00, ent-a 2026-01-15 00:00~2026-02-16 00:00, ent-a 2026-02-16 00:00~2026-03-16 00:00, ent-b 2026-01-15 00:00~2026-02-16 00:00');
select pg_temp.grant_order('ent-prev-1', '2026-01-15 10:00');
select pg_temp.expect_text('PRD-04#10.6 미리보기와 부여가 같다',
  pg_temp.grants_of('ent-prev-1'),
  'ent-a 2026-01-15 00:00~2026-02-15 00:00, ent-a 2026-01-15 00:00~2026-02-16 00:00, ent-a 2026-02-16 00:00~2026-03-16 00:00, ent-b 2026-01-15 00:00~2026-02-16 00:00');

-- 보유 중인 학생이 상품을 바꿔 고르면 고른 상품으로 낸다.
select pg_temp.mk_order('ent-prev-2', (select v from ent_student where k = 'preview'), array['ent-pass']);
select pg_temp.expect_text('PRD-04#10.6 미리보기: 바꿔 고른 상품은 보유 기간 뒤에 잇는다',
  pg_temp.preview_of('ent-prev-2', '2026-01-20 10:00', array['ent-month']),
  'ent-a 2026-03-16 00:00~2026-04-16 00:00');
select pg_temp.expect_text('PRD-04#5.6 미리보기: 이용권은 결제한 날부터 30일 뒤 날까지',
  pg_temp.preview_of('ent-prev-2', '2026-01-20 23:30'),
  'ent-a 2026-01-20 00:00~2026-02-20 00:00');

rollback;
