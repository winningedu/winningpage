-- =====================================================================
-- 상품 등록 화면이 만든 행의 결제 부여 SQL 스펙
-- 정본: 어드민 PRD-02#8.1, 8.2, 8.3, 8.4, 11.3
--
-- products 의 칸과 값은 apps/api/_routes/admin/products.ts 의 POST 가 넣는 모양 그대로 적는다.
-- 부여는 운영 함수 fn_grant_program_access_for_order 를 그대로 부른다.
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/product-register-grant.spec.sql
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
    p_tag || '@register-grant-spec.test', 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_tag, 'user', 'student', p_tag || '@register-grant-spec.test', 'Asia/Seoul')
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

insert into public.programs (program_key, name) values ('reg-a', 'reg-a')
on conflict (program_key) do nothing;

-- 등록 한 건. slug 는 상품 id 다. 판매 중이므로 is_active, is_orderable 이 모두 참이다.
create function pg_temp.register(
  p_tag text, p_program text, p_list int, p_price int,
  p_months int, p_sessions int, p_validity_days int, p_base_monthly int
) returns text
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.products (
    id, slug, service_key, service_name, service_desc, name, badge, list_price, price,
    is_active, is_orderable, is_recommended, display_starts_on, display_ends_on,
    duration_months, session_quota, validity_days, base_monthly_price, program_key
  ) values (
    v_id, v_id::text, 'zr', 'spec', null, p_tag, null, p_list, p_price,
    true, true, false, '2026-01-01', '2026-12-31',
    p_months, p_sessions, p_validity_days, p_base_monthly, p_program
  );
  return v_id::text;
end $$;

-- 새 학생이 그 상품 하나를 서울 2026-01-15 10:00 에 결제한 부여 결과.
create function pg_temp.bought(p_tag text, p_slug text) returns jsonb
language plpgsql as $$
begin
  perform pg_temp.mk_order(p_tag, pg_temp.mk_student(p_tag), array[p_slug]);
  return pg_temp.grant_order(p_tag, '2026-01-15 10:00');
end $$;

create temp table reg_made (k text primary key, slug text);
insert into reg_made values
  ('pass',  pg_temp.register('reg pass',  'reg-a', 3500,  3500,  null, 1,    30,   null)),
  ('month', pg_temp.register('reg month', 'reg-a', 75000, 67500, 3,    null, null, 25000)),
  ('count', pg_temp.register('reg count', 'reg-a', 15000, 15000, 1,    2,    null, null)),
  ('none',  pg_temp.register('reg none',  null,    3500,  3500,  null, 1,    30,   null));

create temp table reg_result as
  select k, pg_temp.bought('reg-' || k, slug) as result from reg_made;

select pg_temp.expect_text('PRD-02#8.4 횟수 상품: 결제한 날부터 30일 이용권이 나간다',
  pg_temp.grant_of('reg-pass', 'reg-a'), '-/1 2026-01-15 00:00~2026-02-15 00:00');
select pg_temp.expect_text('PRD-02#8.1 월 입력 상품: 개월 이용권이 나간다',
  pg_temp.grant_of('reg-month', 'reg-a'), '3/- 2026-01-15 00:00~2026-04-16 00:00');
select pg_temp.expect_text('PRD-02#8.3 기간과 횟수 상품: 개월과 회차가 함께 나간다',
  pg_temp.grant_of('reg-count', 'reg-a'), '1/2 2026-01-15 00:00~2026-02-16 00:00');
select pg_temp.expect_text('PRD-02#11.3 할인 상품의 부여는 할인한 판매가격이 결제액이다',
  (select paid_amount::text from public.program_access_grants where order_id = 'reg-month'), '67500');
-- 서비스가 정해지지 않은 상품은 결제해도 이용권이 없다. 그래서 등록 API 가 판매 중 상태를 막는다.
select pg_temp.expect_text('program_key 없는 상품은 부여를 건너뛴다',
  (select result -> 'skipped' -> 0 ->> 'reason' from reg_result where k = 'none'),
  'no_program_key_mapping');

rollback;
