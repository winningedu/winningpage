-- =====================================================================
-- 상품 노출과 이용권 SQL 스펙
-- 정본: 어드민 PRD-01#12, PRD-01-1#2.6, PRD-04#5.7, 6.3, 7.2, 7.3, 10.3, 10.4, 10.11
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/product-access.spec.sql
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

create function pg_temp.expect_error(t text, p_sql text, want text) returns void
language plpgsql as $$
declare
  v_state text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state is distinct from want then
      raise exception '[FAIL] %: sqlstate %, want %', t, v_state, want;
    end if;
    raise notice '[PASS] % = %', t, want;
    return;
  end;
  raise exception '[FAIL] %: 예외가 나지 않았다, want %', t, want;
end $$;

create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create temp table fx (k text primary key, v uuid);
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;

-- 성인 회원을 만들고 fx 에 p_tag 로 적는다.
create function pg_temp.mk_user(p_tag text, p_member_type text, p_tenant uuid default null) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  -- 픽스처는 로그인 세션 없이 만든다(앞에서 as_user 로 바꾼 값을 지운다).
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data
  ) values (
    v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_tag || '@product-access.test', 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_tag, 'user', p_member_type, p_tag || '@product-access.test', 'Asia/Seoul')
  on conflict (id) do update set member_type = excluded.member_type;
  update public.profiles set tenant_id = p_tenant where id = v_id;
  if p_member_type = 'student' then
    update public.profiles set birth_date = '2000-01-01' where id = v_id;
  end if;
  insert into fx values (p_tag, v_id);
  return v_id;
end $$;

create function pg_temp.link(p_parent text, p_student text) returns void
language sql as $$
  insert into public.parent_child_links (parent_id, student_id, status, responded_at)
  values (pg_temp.id(p_parent), pg_temp.id(p_student), 'approved', now())
$$;

insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
values ('PAAAAAAA', 'pa-a', '부산', '캠퍼스', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')), ('PBBBBBBB', 'pa-b', '부산', '캠퍼스', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into fx select 'ta', id from public.tenants where code = 'PAAAAAAA';
insert into fx select 'tb', id from public.tenants where code = 'PBBBBBBB';

-- ---------------------------------------------------------------------
-- PRD-04#6.3 소속 지정 패키지는 학생 본인이나 매칭된 학부모의 소속으로만 보인다
-- ---------------------------------------------------------------------
-- 학부모(소속 없음)가 자녀 둘과 연결돼 있고 첫째만 A 소속, 둘째는 B 소속이다.
select pg_temp.mk_user('vis-parent', 'parent');
select pg_temp.mk_user('vis-kid-a', 'student', pg_temp.id('ta'));
select pg_temp.mk_user('vis-kid-b', 'student', pg_temp.id('tb'));
select pg_temp.link('vis-parent', 'vis-kid-a');
select pg_temp.link('vis-parent', 'vis-kid-b');

create function pg_temp.visible(p_student text) returns text
language sql as $$
  select coalesce(string_agg(t.name, ',' order by t.name), 'none')
    from unnest(public.fn_matched_tenant_ids(pg_temp.id(p_student))) as m(id)
    join public.tenants t on t.id = m.id
$$;

select pg_temp.as_user(pg_temp.id('vis-parent'));
select pg_temp.expect_text('PRD-04#6.3 첫째의 주문에서는 첫째 소속만', pg_temp.visible('vis-kid-a'), 'pa-a');
select pg_temp.expect_text('PRD-04#6.3 둘째의 주문에서는 둘째 소속만', pg_temp.visible('vis-kid-b'), 'pa-b');

-- 매칭된 학부모의 소속은 학생에게도 맞는다. 로그인하지 않으면 아무것도 없다.
select pg_temp.mk_user('vis-parent-a', 'parent', pg_temp.id('ta'));
select pg_temp.mk_user('vis-kid-c', 'student');
select pg_temp.link('vis-parent-a', 'vis-kid-c');
select pg_temp.as_user(pg_temp.id('vis-kid-c'));
select pg_temp.expect_text('PRD-04#6.3 학생은 매칭된 학부모의 소속으로 본다', pg_temp.visible('vis-kid-c'), 'pa-a');
select pg_temp.as_user(pg_temp.id('vis-parent-a'));
select pg_temp.expect_text('PRD-04#6.3 학부모는 본인 소속으로 본다', pg_temp.visible('vis-kid-c'), 'pa-a');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
select pg_temp.expect_text('PRD-04#6.3 로그인하지 않으면 보이지 않는다', pg_temp.visible('vis-kid-a'), 'none');

-- ---------------------------------------------------------------------
-- PRD-04#7.2 마감 일자가 지나면 새 신청을 받지 않는다. 날짜는 신청하는 사람의 시간대 기준 오늘과 비교한다
-- 마감 일자 당일은 정본이 아직 정하지 않아(PRD-Q86) 단언하지 않는다.
-- ---------------------------------------------------------------------
insert into public.programs (program_key, name) values ('pa-a', 'pa-a'), ('pa-b', 'pa-b')
on conflict (program_key) do nothing;
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months)
values ('zp', 'spec', 'pa period', 'pa-period', 'pa-a', 10000, 10000, 1);

-- 마감 일자를 p_zone 의 오늘에서 p_days 만큼 옮긴 날로 둔다.
create function pg_temp.end_on(p_zone text, p_days int) returns void
language sql as $$
  update public.products
     set display_starts_on = public.fn_local_date(now(), p_zone) - 30,
         display_ends_on = public.fn_local_date(now(), p_zone) + p_days
   where slug = 'pa-period'
$$;

create function pg_temp.items(p_slug text) returns jsonb
language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'product_id', p.id, 'product_slug', p.slug, 'service_key', p.service_key,
    'name', p.name, 'list_price', p.list_price, 'price', p.price, 'quantity', 1))
    from public.products p where p.slug = p_slug
$$;

create function pg_temp.request_sql(p_order text, p_student text, p_parent text) returns text
language sql as $$
  select format($q$select * from public.fn_request_enrollment(%L, %L, %L, 'a@b.c', 'n', pg_temp.items('pa-period'), 10000, 10000)$q$,
                p_order, pg_temp.id(p_student), pg_temp.id(p_parent))
$$;

-- 두 시간대는 늘 하루 이상 날짜가 다르다. 학생은 앞선 쪽(Kiritimati)에 있다.
select pg_temp.mk_user('end-parent', 'parent');
select pg_temp.mk_user('end-kid', 'student');
select pg_temp.link('end-parent', 'end-kid');
update public.profiles set time_zone = 'Pacific/Kiritimati' where id = pg_temp.id('end-kid');
select pg_temp.end_on('Pacific/Pago_Pago', 0);
select pg_temp.expect_error('PRD-04#7.2 신청하는 사람의 오늘이 마감 일자를 지났으면 거절',
  pg_temp.request_sql('pa-late', 'end-kid', 'end-parent'), 'WC065');
update public.profiles set time_zone = 'Pacific/Pago_Pago' where id = pg_temp.id('end-kid');
select pg_temp.end_on('Pacific/Pago_Pago', 1);
do $$ begin execute pg_temp.request_sql('pa-open', 'end-kid', 'end-parent'); end $$;
select pg_temp.expect_text('PRD-04#7.2 마감 일자 전이면 받는다',
  (select approval_status from public.orders where id = 'pa-open'), 'requested');

-- 학부모가 만드는 새 결제 요청도 같다. 학부모의 시간대로 오늘을 센다.
select pg_temp.end_on('Pacific/Pago_Pago', 0);
update public.profiles set time_zone = 'Pacific/Kiritimati' where id = pg_temp.id('end-parent');
select pg_temp.as_user(pg_temp.id('end-parent'));
select pg_temp.expect_error('PRD-04#7.2 학부모의 새 결제 요청도 마감 뒤에는 거절',
  format($q$select * from public.fn_parent_create_enrollment('pa-open', %L::jsonb)$q$,
    (select jsonb_build_array(jsonb_build_object('product_id', id)) from public.products where slug = 'pa-period')),
  'WC065');

-- ---------------------------------------------------------------------
-- PRD-04#7.3 마감은 신청할 때만 본다. 마감 전에 한 신청은 마감 뒤에도 승인하고 결제할 수 있다
-- ---------------------------------------------------------------------
select pg_temp.end_on('Pacific/Pago_Pago', 1);
update public.products set sale_ends_at = now() + interval '1 day' where slug = 'pa-period';
select pg_temp.mk_user('app-parent', 'parent');
select pg_temp.mk_user('app-kid', 'student');
select pg_temp.link('app-parent', 'app-kid');
do $$ begin execute pg_temp.request_sql('pa-approve', 'app-kid', 'app-parent'); end $$;
-- 신청한 뒤 마감이 지난다.
select pg_temp.end_on('Pacific/Pago_Pago', -5);
update public.products set sale_ends_at = now() - interval '1 day' where slug = 'pa-period';
select pg_temp.as_user(pg_temp.id('app-parent'));
select pg_temp.expect_text('PRD-04#7.3 마감 뒤에도 승인한다',
  (select approval_status from public.fn_respond_enrollment('pa-approve', true)), 'approved');
select pg_temp.expect_text('PRD-04#7.3 마감 뒤에도 결제를 잡는다',
  (select public.fn_claim_order_payment('pa-approve', pg_temp.id('app-parent')) ->> 'ok'), 'true');
update public.orders set status = 'paid', paid_at = now() where id = 'pa-approve';
select public.fn_grant_program_access_for_order('pa-approve', pg_temp.id('app-parent'), now());
select pg_temp.expect_text('PRD-04#7.3 결제하면 이용권이 생긴다',
  (select count(*)::text from public.program_access_grants where order_id = 'pa-approve' and revoked_at is null), '1');

-- ---------------------------------------------------------------------
-- PRD-01#12.4, 12.5 상품을 숨기거나 판매를 멈춰도 산 이용권은 남는다. 상품의 상태와 이용권은 따로 둔다
-- ---------------------------------------------------------------------
insert into public.programs (program_key, name) values ('pa-keep', 'pa-keep') on conflict (program_key) do nothing;
insert into public.products
  (service_key, service_name, name, slug, program_key, list_price, price, duration_months)
values ('zp', 'spec', 'pa keep', 'pa-keep', 'pa-keep', 10000, 10000, 1);
select pg_temp.mk_user('keep-kid', 'student');

-- 학생 본인 결제 주문을 결제 완료로 만들고 이용권을 준다.
create function pg_temp.buy(p_order text, p_student text, p_slug text, p_paid timestamptz default now()) returns void
language plpgsql as $$
declare
  v_p public.products;
begin
  select * into v_p from public.products where slug = p_slug;
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, paid_at, created_at,
    student_profile_id, approval_status, approval_method, requested_at, responded_at
  ) values (
    p_order, pg_temp.id(p_student), 'paid', p_order, v_p.list_price, v_p.list_price - v_p.price, v_p.price,
    'spec@test.local', now(), now(), pg_temp.id(p_student), 'approved', 'self', now(), now()
  );
  insert into public.order_items (order_id, product_slug, service_key, name, list_price, price, quantity, product_id)
  values (p_order, v_p.slug, v_p.service_key, v_p.name, v_p.list_price, v_p.price, 1, v_p.id);
  perform public.fn_grant_program_access_for_order(p_order, pg_temp.id(p_student), p_paid);
end $$;

create function pg_temp.access_of(p_student text, p_key text) returns text
language sql as $$
  select format('%s %s %s', allowed, reason, expires_at)
    from public.fn_program_access_state(pg_temp.id(p_student), array[p_key])
$$;

select pg_temp.buy('pa-keep-1', 'keep-kid', 'pa-keep');
create temp table kept as
  select pg_temp.access_of('keep-kid', 'pa-keep') as access,
         (select to_jsonb(g) from public.program_access_grants g where g.order_id = 'pa-keep-1') as ledger;
select pg_temp.expect_text('PRD-01#12.4 산 직후에는 쓸 수 있다',
  (select split_part(access, ' ', 1) from kept), 't');
update public.products set is_orderable = false where slug = 'pa-keep';
select pg_temp.expect_text('PRD-01#12.4 판매를 멈춰도 이용권은 그대로 쓴다',
  pg_temp.access_of('keep-kid', 'pa-keep'), (select access from kept));
update public.products set is_active = false where slug = 'pa-keep';
select pg_temp.expect_text('PRD-01#12.4 숨겨도 이용권은 그대로 쓴다',
  pg_temp.access_of('keep-kid', 'pa-keep'), (select access from kept));
select pg_temp.expect_text('PRD-01#12.5 상품 상태를 바꿔도 이용권 장부는 바뀌지 않는다',
  (select (to_jsonb(g) = (select ledger from kept))::text
     from public.program_access_grants g where g.order_id = 'pa-keep-1'), 'true');

-- ---------------------------------------------------------------------
-- PRD-01-1#2.6 주문에 카테고리 이름을 따로 저장하지 않는다. 이름을 바꾸면 지난 수강 내역의 서비스 이름도 바뀐다
-- ---------------------------------------------------------------------
-- 지난 수강 내역이 서비스 이름을 얻는 길: 주문 줄의 상품에서 읽는다.
create function pg_temp.history_service(p_order text) returns text
language sql as $$
  select p.service_name from public.order_items i join public.products p on p.id = i.product_id
   where i.order_id = p_order
$$;
select pg_temp.expect_text('PRD-01-1#2.6 주문 줄에 카테고리 이름 칸이 없다',
  (select coalesce(string_agg(column_name, ',' order by column_name), 'none')
     from information_schema.columns
    where table_schema = 'public' and table_name in ('orders', 'order_items')
      and column_name in ('service_name', 'category_name')), 'none');
update public.products set service_name = '바뀐 이름' where service_key = 'zp';
select pg_temp.expect_text('PRD-01-1#2.6 지난 주문의 서비스 이름이 함께 바뀐다',
  pg_temp.history_service('pa-keep-1'), '바뀐 이름');

-- ---------------------------------------------------------------------
-- PRD-04#5.7 한 패키지에 같은 서비스는 한 번만 넣는다
-- ---------------------------------------------------------------------
insert into public.programs (program_key, name) values ('pa-p1', 'pa-p1'), ('pa-p2', 'pa-p2')
on conflict (program_key) do nothing;
insert into public.products
  (id, service_key, service_name, name, slug, program_key, list_price, price, duration_months, session_quota, validity_days)
values
  ('00000000-0000-4000-8000-00000000da01', 'zp', 'spec', 'pa one month', 'pa-one-month', 'pa-p1', 25000, 25000, 1, null, null),
  ('00000000-0000-4000-8000-00000000da02', 'zp', 'spec', 'pa one pack', 'pa-one-pack', 'pa-p1', 5000, 5000, 1, 2, null),
  ('00000000-0000-4000-8000-00000000da03', 'zp', 'spec', 'pa two pass', 'pa-two-pass', 'pa-p2', 10000, 10000, null, 1, 30);

create function pg_temp.pkg_values(p_name text, p_tenant uuid) returns jsonb
language sql as $$
  select jsonb_build_object(
    'service_key', 'zp', 'service_name', 'spec', 'service_desc', null, 'service_sort_order', 3,
    'name', p_name, 'badge', null, 'list_price', 9900, 'price', 9900,
    'is_active', true, 'is_orderable', true, 'is_recommended', false,
    'display_starts_on', null, 'display_ends_on', null, 'tenant_id', p_tenant)
$$;

create function pg_temp.component(p_product text, p_list int) returns jsonb
language sql as $$
  select jsonb_build_object(
    'program_key', program_key, 'component_product_id', id, 'duration_months', duration_months,
    'session_quota', session_quota, 'validity_days', validity_days, 'list_price', p_list)
    from public.products where slug = p_product
$$;

select pg_temp.expect_error('PRD-04#5.7 같은 서비스를 두 번 넣은 패키지는 저장하지 않는다',
  $q$select public.fn_admin_save_package_product(
       '00000000-0000-4000-8000-00000000dbf0', pg_temp.pkg_values('pa 중복', null),
       jsonb_build_array(pg_temp.component('pa-one-month', 25000), pg_temp.component('pa-one-pack', 5000)), true)$q$,
  '23505');
select pg_temp.expect_text('PRD-04#5.7 거절하면 상품도 남지 않는다',
  (select count(*)::text from public.products where id = '00000000-0000-4000-8000-00000000dbf0'), '0');

-- ---------------------------------------------------------------------
-- PRD-04#10.3 패키지 자체에는 이용기간과 횟수가 없고 구성마다 둔다
-- PRD-04#10.4 남은 기간이 없으면 구성의 이용기간은 구매자 시간대의 결제한 날에 시작한다
-- ---------------------------------------------------------------------
select public.fn_admin_save_package_product(
  '00000000-0000-4000-8000-00000000dbf1', pg_temp.pkg_values('pa 패키지', null),
  jsonb_build_array(pg_temp.component('pa-one-month', 25000), pg_temp.component('pa-two-pass', 10000)), true);
select pg_temp.expect_text('PRD-04#10.3 패키지 상품 행에는 이용 조건이 없다',
  (select format('%s %s %s', coalesce(duration_months::text, '-'), coalesce(session_quota::text, '-'),
                 coalesce(validity_days::text, '-'))
     from public.products where id = '00000000-0000-4000-8000-00000000dbf1'), '- - -');
select pg_temp.mk_user('pkg-kid', 'student');
update public.profiles set time_zone = 'America/New_York' where id = pg_temp.id('pkg-kid');
-- 뉴욕 11월 22일 22시 결제. UTC 로는 11월 23일이다.
select pg_temp.buy('pa-pkg-1', 'pkg-kid',
  (select slug from public.products where id = '00000000-0000-4000-8000-00000000dbf1'), '2026-11-23T03:00:00Z');
select pg_temp.expect_text('PRD-04#10.3 구성마다 그 구성의 개월과 횟수로 준다',
  (select string_agg(format('%s:%s/%s', program_key, coalesce(granted_months::text, '-'),
                            coalesce(granted_sessions::text, '-')), ',' order by program_key)
     from public.program_access_grants where order_id = 'pa-pkg-1'), 'pa-p1:1/-,pa-p2:-/1');
-- 뉴욕 11월 22일 0시(UTC 05시)에 시작한다. UTC 날짜로 자르면 다른 시각이 된다.
select pg_temp.expect_text('PRD-04#10.4 구매자 시간대의 결제한 날에 시작한다',
  (select string_agg(program_key || ':' || (starts_at at time zone 'UTC')::text, ',' order by program_key)
     from public.program_access_grants where order_id = 'pa-pkg-1'),
  'pa-p1:2026-11-22 05:00:00,pa-p2:2026-11-22 05:00:00');

-- ---------------------------------------------------------------------
-- PRD-04#10.11 소속 지정 패키지가 든 주문 전체에 쿠폰을 쓰지 못한다
-- ---------------------------------------------------------------------
select public.fn_admin_save_package_product(
  '00000000-0000-4000-8000-00000000dbf2', pg_temp.pkg_values('pa 소속 패키지', pg_temp.id('ta')),
  jsonb_build_array(pg_temp.component('pa-one-month', 25000)), true);
insert into public.coupons (id, title, slug, discount_amount, grant_type)
values ('00000000-0000-4000-8000-00000000dcc1', 'pa coupon', 'pa-coupon', 1000, 'auto');
select pg_temp.mk_user('cp-parent', 'parent');
select pg_temp.mk_user('cp-kid', 'student', pg_temp.id('ta'));
select pg_temp.link('cp-parent', 'cp-kid');

-- 소속 패키지와 소속 없는 상품을 한 주문에 담는다.
select pg_temp.end_on('Pacific/Pago_Pago', 30);
update public.products set sale_ends_at = null where slug = 'pa-period';
select * from public.fn_request_enrollment('pa-coupon', pg_temp.id('cp-kid'), pg_temp.id('cp-parent'), 'a@b.c', 'n',
  pg_temp.items('pa-period')
    || (select pg_temp.items(slug) from public.products where id = '00000000-0000-4000-8000-00000000dbf2'),
  19900, 19900);
select pg_temp.as_user(pg_temp.id('cp-parent'));

create function pg_temp.coupon_of(p_order text) returns text
language sql as $$
  select format('%s %s', eligible, coalesce(reason, '-'))
    from public.fn_usable_coupons(19900, pg_temp.id('cp-kid'), p_order) where title = 'pa coupon'
$$;
-- 대조: 주문을 넘기지 않으면(소속 상품이 없으면) 이 쿠폰은 쓸 수 있다.
select pg_temp.expect_text('PRD-04#10.11 대조: 이 쿠폰은 평소에는 쓸 수 있다', pg_temp.coupon_of(null), 't -');
select pg_temp.expect_text('PRD-04#10.11 소속 패키지가 든 주문에는 쓸 수 없다',
  pg_temp.coupon_of('pa-coupon'), 'f org_product_excluded');
select pg_temp.expect_text('PRD-04#10.11 승인에서 쿠폰을 넣어도 한 원도 깎지 않는다',
  (select format('%s %s %s', amount, discount_amount, cardinality(coalesce(applied_coupon_ids, '{}')))
     from public.fn_respond_enrollment('pa-coupon', true, null, array['00000000-0000-4000-8000-00000000dcc1'::uuid])),
  '19900 0 0');

rollback;
