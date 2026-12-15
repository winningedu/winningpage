-- =====================================================================
-- 학부모 직접 결제 SQL 스펙: fn_parent_create_purchase (본인 구매 주문, 자녀용 쌍 주문, 상품과 쿠폰 범위, 연결 확인)
-- 근거: decisions.md parent-student-payment (1)-1, (1)-2, (1)-3, (3)-1
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/security-parent-purchase.spec.sql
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
insert into fx values ('parent', pg_temp.mk_user('parent@pp-spec.test', 'parent', 'Europe/Paris'));
insert into fx values ('other_parent', pg_temp.mk_user('other-parent@pp-spec.test', 'parent', 'Europe/Paris'));
insert into fx values ('child', pg_temp.mk_user('child@pp-spec.test', 'student', 'Asia/Seoul'));
insert into fx values ('pending_child', pg_temp.mk_user('pending-child@pp-spec.test', 'student', 'Asia/Seoul'));
insert into fx values ('stranger', pg_temp.mk_user('stranger@pp-spec.test', 'student', 'Asia/Seoul'));

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
values ((select v from fx where k = 'parent'), (select v from fx where k = 'child'), 'approved', now());
insert into public.parent_child_links (parent_id, student_id, status)
values ((select v from fx where k = 'parent'), (select v from fx where k = 'pending_child'), 'pending');

insert into public.programs (program_key, name) values ('diagnose', 'diagnose'), ('growth', 'growth'), ('pp-zf', 'pp-zf') on conflict (program_key) do nothing;
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, service_sort_order, sort_order)
values
  ('diagnose', 'spec', 'pp-diagnose-1m', 'pp-diagnose-1m', 'diagnose', 15000, 10000, 1, 1, 1),
  ('growth', 'spec', 'pp-growth-1m', 'pp-growth-1m', 'growth', 30000, 30000, 1, 2, 1),
  ('zf', 'spec', 'pp-goal-1m', 'pp-goal-1m', 'pp-zf', 25000, 25000, 1, 3, 1);
insert into public.program_access (id, program_key)
select v, 'diagnose' from fx where k in ('parent', 'child') on conflict do nothing;

-- 서버 RPC 와 같은 호출: 상품 slug 와 수량 목록을 items 로 바꿔 부른다. 오류면 SQLSTATE, 아니면 'ok'.
create function pg_temp.items(p_slugs text[], p_quantity integer default 1) returns jsonb
language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('product_id', p.id, 'quantity', p_quantity) order by p.slug), '[]'::jsonb)
    from public.products p where p.slug = any (p_slugs)
$$;

create function pg_temp.buy(p_who text, p_target text, p_slugs text[], p_coupons uuid[] default null, p_quantity integer default 1) returns text
language plpgsql as $$
begin
  perform pg_temp.as_user((select v from fx where k = p_who));
  perform * from public.fn_parent_create_purchase((select v from fx where k = p_target), pg_temp.items(p_slugs, p_quantity), p_coupons);
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- 마지막으로 만든 주문 id 를 fx 가 아니라 order_name 으로 찾지 않고, 호출 결과의 order_id 를 받아 둔다.
create temp table made (n text primary key, order_id text, order_name text, list_amount integer, discount_amount integer, amount integer);
create function pg_temp.make(p_n text, p_who text, p_target text, p_slugs text[], p_coupons uuid[] default null) returns text
language plpgsql as $$
begin
  perform pg_temp.as_user((select v from fx where k = p_who));
  insert into made
  select p_n, r.order_id, r.order_name, r.list_amount, r.discount_amount, r.amount
    from public.fn_parent_create_purchase((select v from fx where k = p_target), pg_temp.items(p_slugs), p_coupons) r;
  return 'ok';
exception when others then
  return sqlstate;
end $$;

-- 1) 본인 구매 주문: 학습진단은 본인 이름으로 사고, 만들자마자 승인된다. 학부모 칸은 비고 결제자와 이용자는 같다.
select pg_temp.expect_text('본인 주문 생성', pg_temp.make('self', 'parent', 'parent', array['pp-diagnose-1m']), 'ok');
select pg_temp.expect_text(
  '본인 주문의 모양',
  (select o.approval_method || '/' || o.approval_status || '/' || o.status || '/' || (o.parent_profile_id is null)::text
          || '/' || (o.user_id = o.student_profile_id)::text || '/' || (o.user_id = (select v from fx where k = 'parent'))::text
          || '/' || (o.responded_at is not null)::text
     from public.orders o join made m on m.order_id = o.id where m.n = 'self'),
  'self/approved/pending/true/true/true/true'
);
select pg_temp.expect_text(
  '금액은 서버가 상품에서 구한다',
  (select m.list_amount || '/' || m.discount_amount || '/' || m.amount || '/' || (select o.amount from public.orders o where o.id = m.order_id) from made m where m.n = 'self'),
  '15000/5000/10000/10000'
);
select pg_temp.expect_text(
  '주문 항목은 상품 가격으로 저장한다',
  (select oi.service_key || '/' || oi.list_price || '/' || oi.price || '/' || oi.quantity
     from public.order_items oi join made m on m.order_id = oi.order_id where m.n = 'self'),
  'diagnose/15000/10000/1'
);

-- 2) 호출자는 학부모 회원이다: 학생 회원과 로그인하지 않은 호출은 WC185.
select pg_temp.expect_text('학생이 부름', pg_temp.buy('child', 'child', array['pp-diagnose-1m']), 'WC185');
select pg_temp.expect_text(
  '로그인하지 않고 부름',
  (select pg_temp.state_of(format($f$select public.fn_parent_create_purchase(%L, pg_temp.items(array['pp-diagnose-1m']), null)$f$, (select v from fx where k = 'parent'))) from (select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true)) c),
  'WC185'
);

-- 3) 본인 구매는 학습진단과 성장설계만 산다(WC187). 쿠폰은 받지 않는다(WC188).
select pg_temp.expect_text('성장설계 본인 구매', pg_temp.buy('parent', 'parent', array['pp-growth-1m']), 'ok');
select pg_temp.expect_text('그 밖의 상품은 본인 구매 불가', pg_temp.buy('parent', 'parent', array['pp-goal-1m']), 'WC187');
select pg_temp.expect_text('허용 상품에 섞인 그 밖의 상품', pg_temp.buy('parent', 'parent', array['pp-diagnose-1m', 'pp-goal-1m']), 'WC187');
-- service_key 가 허용 서비스여도 부여될 program_key 가 밖이면 막는다: 단일 상품과 번들 구성 모두.
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months)
values
  ('growth', 'spec', 'pp-wrong-key', 'pp-wrong-key', 'pp-zf', 30000, 30000, 1),
  ('growth', 'spec', 'pp-no-key', 'pp-no-key', null, 30000, 30000, null);
insert into public.products (service_key, service_name, name, slug, list_price, price)
values ('diagnose', 'spec', 'pp-bundle-ok', 'pp-bundle-ok', 40000, 40000), ('diagnose', 'spec', 'pp-bundle-bad', 'pp-bundle-bad', 40000, 40000);
insert into public.bundle_items (product_id, program_key, duration_months, list_price)
select p.id, v.k, 1, 20000
  from public.products p join (values ('pp-bundle-ok', 'diagnose'), ('pp-bundle-ok', 'growth'), ('pp-bundle-bad', 'diagnose'), ('pp-bundle-bad', 'pp-zf')) v(slug, k) on v.slug = p.slug;
select pg_temp.expect_text('service_key 는 맞고 program_key 가 밖인 상품', pg_temp.buy('parent', 'parent', array['pp-wrong-key']), 'WC187');
select pg_temp.expect_text('program_key 가 없는 상품', pg_temp.buy('parent', 'parent', array['pp-no-key']), 'WC187');
select pg_temp.expect_text('번들 구성이 모두 허용 범위', pg_temp.buy('parent', 'parent', array['pp-bundle-ok']), 'ok');
select pg_temp.expect_text('번들 구성에 범위 밖 program_key', pg_temp.buy('parent', 'parent', array['pp-bundle-bad']), 'WC187');
select pg_temp.expect_text('자녀용은 범위 밖 program_key 도 산다', pg_temp.buy('parent', 'child', array['pp-wrong-key']), 'ok');
select pg_temp.expect_text('쿠폰은 본인 구매에 못 붙인다', pg_temp.buy('parent', 'parent', array['pp-diagnose-1m'], array[gen_random_uuid()]), 'WC188');
select pg_temp.expect_text('빈 쿠폰 목록은 쿠폰 없음과 같다', pg_temp.buy('parent', 'parent', array['pp-diagnose-1m'], array[]::uuid[]), 'ok');

-- 4) 자녀용 주문: 연결된 자녀에게만 만들고 기존 쌍 주문 모양이다(결제자는 학부모, 이용자는 자녀). 상품 범위는 학생이 살 수 있는 전체다.
select pg_temp.expect_text('자녀용 주문 생성', pg_temp.make('kid', 'parent', 'child', array['pp-goal-1m']), 'ok');
select pg_temp.expect_text(
  '자녀용 주문의 모양',
  (select o.approval_method || '/' || o.approval_status || '/' || o.status
          || '/' || (o.parent_profile_id = (select v from fx where k = 'parent'))::text
          || '/' || (o.student_profile_id = (select v from fx where k = 'child'))::text
          || '/' || (o.user_id = o.parent_profile_id)::text
          || '/' || (o.responded_at is not null)::text
     from public.orders o join made m on m.order_id = o.id where m.n = 'kid'),
  'parent_pays/approved/pending/true/true/true/true'
);
select pg_temp.expect_text('자녀용 금액', (select m.list_amount || '/' || m.discount_amount || '/' || m.amount from made m where m.n = 'kid'), '25000/0/25000');
select pg_temp.expect_text('자녀에게 학습진단과 성장설계도 살 수 있다', pg_temp.buy('parent', 'child', array['pp-diagnose-1m', 'pp-growth-1m']), 'ok');

-- 5) 연결이 없거나 승인 전이거나 남의 자녀면 만들지 않는다(WC186).
select pg_temp.expect_text('연결 없는 학생', pg_temp.buy('parent', 'stranger', array['pp-goal-1m']), 'WC186');
select pg_temp.expect_text('승인 전 연결', pg_temp.buy('parent', 'pending_child', array['pp-goal-1m']), 'WC186');
select pg_temp.expect_text('다른 학부모의 자녀', pg_temp.buy('other_parent', 'child', array['pp-goal-1m']), 'WC186');
select pg_temp.expect_text(
  '이용자를 비우고 부름',
  (select pg_temp.state_of($f$select public.fn_parent_create_purchase(null, pg_temp.items(array['pp-diagnose-1m']), null)$f$) from (select pg_temp.as_user((select v from fx where k = 'parent'))) a),
  'WC186'
);
select pg_temp.expect_text(
  '막힌 요청은 주문을 남기지 않는다',
  (select count(*)::text from public.orders where student_profile_id in (select v from fx where k in ('stranger', 'pending_child'))),
  '0'
);

-- 5-1) 자녀용 주문은 같은 자녀의 겹치는 서비스 열린 요청을 대체하고, 겹치지 않는 요청은 그대로 둔다(서비스 하나가 두 번 결제되지 않게).
insert into public.orders (id, user_id, student_profile_id, parent_profile_id, status, order_name, list_amount, discount_amount, amount, customer_email, approval_method, approval_status)
select o.id, (select v from fx where k = 'parent'), (select v from fx where k = 'child'), (select v from fx where k = 'parent'), 'pending', o.id, 10000, 0, 10000, 'child@pp-spec.test', 'parent_pays', 'requested'
  from (values ('pp-open-diagnose'), ('pp-open-zf')) o(id);
insert into public.order_items (order_id, product_id, product_slug, service_key, name, list_price, price, quantity)
select v.oid, p.id, p.slug, p.service_key, p.name, 10000, 10000, 1
  from (values ('pp-open-diagnose', 'pp-diagnose-1m'), ('pp-open-zf', 'pp-goal-1m')) v(oid, slug) join public.products p on p.slug = v.slug;
select pg_temp.expect_text('겹치는 열린 요청이 있는 자녀용 주문', pg_temp.make('supersede', 'parent', 'child', array['pp-diagnose-1m']), 'ok');
select pg_temp.expect_text(
  '겹치는 서비스의 열린 요청은 새 주문으로 대체된다',
  (select o.approval_status || '/' || o.status || '/' || (o.superseded_by_order_id = (select order_id from made where n = 'supersede'))::text from public.orders o where o.id = 'pp-open-diagnose'),
  'superseded/canceled/true'
);
select pg_temp.expect_text(
  '겹치지 않는 서비스의 열린 요청은 그대로다',
  (select o.approval_status || '/' || o.status from public.orders o where o.id = 'pp-open-zf'),
  'requested/pending'
);
select pg_temp.expect_text(
  '새 주문은 대체되지 않고 승인된다',
  (select o.approval_status || '/' || o.status from public.orders o join made m on m.order_id = o.id where m.n = 'supersede'),
  'approved/pending'
);

-- 6) 자녀용 주문의 쿠폰은 fn_respond_enrollment 가 적용한다: 할인이 주문 금액에 반영되고 사용 기록이 남는다.
insert into public.coupons (title, slug, discount_amount, grant_type) values ('pp-auto-3000', 'pp-auto-3000', 3000, 'auto');
select pg_temp.expect_text(
  '쿠폰 적용 자녀용 주문',
  pg_temp.make('kid_coupon', 'parent', 'child', array['pp-goal-1m'], array[(select id from public.coupons where slug = 'pp-auto-3000')]),
  'ok'
);
select pg_temp.expect_text(
  '쿠폰 할인은 응답과 주문에 같이 반영된다',
  (select m.list_amount || '/' || m.discount_amount || '/' || m.amount || '/' || o.discount_amount || '/' || o.amount
     from made m join public.orders o on o.id = m.order_id where m.n = 'kid_coupon'),
  '25000/3000/22000/3000/22000'
);
select pg_temp.expect_text(
  '쿠폰 사용 기록',
  (select count(*)::text from public.coupon_redemptions cr join made m on m.order_id = cr.order_id where m.n = 'kid_coupon'),
  '1'
);

-- 7) 상품 검증은 학생 결제 요청과 같다: 빈 목록(WC054), 판매하지 않거나 중복이거나 없는 상품(WC056), 수량(WC068), 금액(WC001).
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, is_active, is_orderable)
values
  ('growth', 'spec', 'pp-inactive', 'pp-inactive', 'growth', 30000, 30000, 1, false, true),
  ('growth', 'spec', 'pp-hidden', 'pp-hidden', 'growth', 30000, 30000, 1, true, false),
  ('growth', 'spec', 'pp-free', 'pp-free', 'growth', 0, 0, 1, true, true);

select pg_temp.expect_text('빈 상품 목록', pg_temp.buy('parent', 'parent', array[]::text[]), 'WC054');
select pg_temp.expect_text('판매 중이 아닌 상품', pg_temp.buy('parent', 'parent', array['pp-inactive']), 'WC056');
select pg_temp.expect_text('주문 불가 상품', pg_temp.buy('parent', 'child', array['pp-hidden']), 'WC056');
select pg_temp.expect_text(
  '같은 상품 두 번',
  (select pg_temp.state_of(format($f$select public.fn_parent_create_purchase(%L, %L::jsonb, null)$f$, (select v from fx where k = 'parent'),
     (select jsonb_build_array(jsonb_build_object('product_id', id), jsonb_build_object('product_id', id))::text from public.products where slug = 'pp-diagnose-1m')))
   from (select pg_temp.as_user((select v from fx where k = 'parent'))) a),
  'WC056'
);
select pg_temp.expect_text('없는 상품', (select pg_temp.state_of(format($f$select public.fn_parent_create_purchase(%L, '[{"product_id":"%s"}]'::jsonb, null)$f$, (select v from fx where k = 'parent'), gen_random_uuid())) from (select pg_temp.as_user((select v from fx where k = 'parent'))) a), 'WC056');
select pg_temp.expect_text('일반 상품 수량 2', pg_temp.buy('parent', 'parent', array['pp-diagnose-1m'], null, 2), 'WC068');
select pg_temp.expect_text('수량 0', pg_temp.buy('parent', 'parent', array['pp-diagnose-1m'], null, 0), 'WC068');
select pg_temp.expect_text('0원 주문', pg_temp.buy('parent', 'parent', array['pp-free']), 'WC001');

-- 8) 기관 한정 상품(WC064)은 자녀와 학부모 둘 중 한쪽만 기관에 속해도 살 수 있다. 판매 종료 상품은 WC065.
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year) values ('T8PPAAAA', 'pp-tenant', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, tenant_id)
values
  ('growth', 'spec', 'pp-org', 'pp-org', 'growth', 30000, 30000, 1, (select id from public.tenants where code = 'T8PPAAAA'));
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, sale_ends_at)
values
  ('growth', 'spec', 'pp-ended', 'pp-ended', 'growth', 30000, 30000, 1, now() - interval '1 day');

select pg_temp.expect_text('기관 밖 학부모와 자녀', pg_temp.buy('parent', 'child', array['pp-org']), 'WC064');
select pg_temp.expect_text('기관 밖 학부모 본인 구매', pg_temp.buy('parent', 'parent', array['pp-org']), 'WC064');
set local session_replication_role = replica;
update public.profiles set tenant_id = (select id from public.tenants where code = 'T8PPAAAA') where id = (select v from fx where k = 'child');
set local session_replication_role = origin;
select pg_temp.expect_text('자녀만 기관에 속함', pg_temp.buy('parent', 'child', array['pp-org']), 'ok');
set local session_replication_role = replica;
update public.profiles set tenant_id = null where id = (select v from fx where k = 'child');
set local session_replication_role = origin;
set local session_replication_role = replica;
update public.profiles set tenant_id = (select id from public.tenants where code = 'T8PPAAAA') where id = (select v from fx where k = 'parent');
set local session_replication_role = origin;
select pg_temp.expect_text('학부모만 기관에 속함', pg_temp.buy('parent', 'child', array['pp-org']), 'ok');
select pg_temp.expect_text('판매 종료 상품', pg_temp.buy('parent', 'child', array['pp-ended']), 'WC065');

-- 노출 마감 일자는 신청하는 학부모의 시간대 오늘과 비교한다: 어제까지면 WC065, 오늘까지면 당일이라 막지 않는다.
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months, display_starts_on, display_ends_on)
select 'growth', 'spec', v.slug, v.slug, 'growth', 30000, 30000, 1,
       public.fn_local_date(now(), (select pr.time_zone from public.profiles pr where pr.id = (select f.v from fx f where f.k = 'parent'))) + v.days - 30,
       public.fn_local_date(now(), (select pr.time_zone from public.profiles pr where pr.id = (select f.v from fx f where f.k = 'parent'))) + v.days
  from (values ('pp-display-past', -1), ('pp-display-today', 0)) as v(slug, days);
select pg_temp.expect_text('노출 마감 일자가 지난 상품', pg_temp.buy('parent', 'child', array['pp-display-past']), 'WC065');
select pg_temp.expect_text('노출 마감 일자가 지난 상품 본인 구매', pg_temp.buy('parent', 'parent', array['pp-display-past']), 'WC065');
select pg_temp.expect_text('노출 마감 일자 당일은 막지 않음', pg_temp.buy('parent', 'child', array['pp-display-today']), 'ok');

-- 9) 결제 claim, 부여, 환불은 기존 경로 그대로다. 본인 구매는 학부모가 결제자이자 이용자이고, 자녀용은 학부모가 결제자다.
select pg_temp.expect_text('본인 주문 생성', pg_temp.make('pay_self', 'parent', 'parent', array['pp-diagnose-1m']), 'ok');
select pg_temp.expect_text('본인 주문을 자녀가 claim', public.fn_claim_order_payment((select order_id from made where n = 'pay_self'), (select v from fx where k = 'child')) ->> 'reason', 'payer_mismatch');
select pg_temp.expect_text('본인 주문을 학부모가 claim', public.fn_claim_order_payment((select order_id from made where n = 'pay_self'), (select v from fx where k = 'parent')) ->> 'ok', 'true');
select pg_temp.expect_text('자녀용 주문을 학부모가 claim', public.fn_claim_order_payment((select order_id from made where n = 'kid'), (select v from fx where k = 'parent')) ->> 'ok', 'true');
select pg_temp.expect_text('자녀용 주문을 자녀가 claim', public.fn_claim_order_payment((select order_id from made where n = 'kid_coupon'), (select v from fx where k = 'child')) ->> 'reason', 'payer_mismatch');

update public.orders set status = 'paid', paid_at = now(), raw = '{}'::jsonb where id in (select order_id from made where n in ('pay_self', 'kid'));
select pg_temp.expect_text('본인 주문 부여', public.fn_grant_program_access_for_order((select order_id from made where n = 'pay_self'), (select v from fx where k = 'parent'), now()) ->> 'ok', 'true');
select pg_temp.expect_text(
  '부여는 학부모 프로필에 생긴다',
  (select count(*)::text from public.program_access_grants g
    where g.order_id = (select order_id from made where n = 'pay_self') and g.profile_id = (select v from fx where k = 'parent')),
  '1'
);
select pg_temp.expect_text('자녀용 주문 부여', public.fn_grant_program_access_for_order((select order_id from made where n = 'kid'), (select v from fx where k = 'parent'), now()) ->> 'ok', 'true');
select pg_temp.expect_text(
  '자녀용 부여는 자녀 프로필에 생긴다',
  (select count(*)::text from public.program_access_grants g
    where g.order_id = (select order_id from made where n = 'kid') and g.profile_id = (select v from fx where k = 'child')),
  '1'
);

select pg_temp.as_user((select v from fx where k = 'parent'));
select pg_temp.expect_text('학부모의 본인 주문 환불 신청', pg_temp.state_of(format($f$select public.fn_request_refund(%L, '변심')$f$, (select order_id from made where n = 'pay_self'))), 'ok');
select pg_temp.expect_text(
  '본인 주문 환불은 즉시 승인',
  (select approval_status from public.refund_requests r where r.order_id = (select order_id from made where n = 'pay_self') order by r.created_at desc limit 1),
  'approved'
);
select pg_temp.expect_text('학부모의 자녀용 주문 환불 신청', pg_temp.state_of(format($f$select public.fn_request_refund(%L, '변심')$f$, (select order_id from made where n = 'kid'))), 'ok');

-- 10) 권한: 로그인하지 않은 호출은 함수에 닿지 못한다.
select pg_temp.expect_text('anon 실행 권한', has_function_privilege('anon', 'public.fn_parent_create_purchase(uuid, jsonb, uuid[])', 'execute')::text, 'false');
select pg_temp.expect_text('authenticated 실행 권한', has_function_privilege('authenticated', 'public.fn_parent_create_purchase(uuid, jsonb, uuid[])', 'execute')::text, 'true');

rollback;
