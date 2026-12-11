-- =====================================================================
-- 코드 발행 쿠폰의 무작위 코드(CPN-05 1, 2, 3, 4)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-code.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다.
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

create function pg_temp.expect_check(t text, p_sql text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when check_violation then
    raise notice '[PASS] %', t;
    return;
  end;
  raise exception '[FAIL] %: 저장됐다', t;
end $$;

create function pg_temp.expect_check_unique(t text, p_sql text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when unique_violation then
    raise notice '[PASS] %', t;
    return;
  end;
  raise exception '[FAIL] %: 저장됐다', t;
end $$;

create function pg_temp.codes(p_slug text) returns text
language sql as $$
  select format('%s %s', count(cc.code), count(distinct cc.code))
    from public.coupons c
    left join public.coupon_codes cc on cc.coupon_id = c.id
   where c.slug = p_slug
$$;

-- 임시저장은 코드를 만들지 않고, 등록하면 발행 수량만큼 만든다.
insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user, is_draft, is_active)
values ('cd-draft', 1000, 'cd-draft', 'auto', 'random', 5, null, true, false);
select pg_temp.expect_text('CPN-05#1.5 임시저장은 코드를 만들지 않는다', pg_temp.codes('cd-draft'), '0 0');

update public.coupons set is_draft = false, is_active = true where slug = 'cd-draft';
select pg_temp.expect_text('CPN-05#1.5 CPN-05#2.3 등록하면 발행 수량만큼 서로 다른 코드를 만든다', pg_temp.codes('cd-draft'), '5 5');

insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user)
values ('cd-new', 1000, 'cd-new', 'auto', 'random', 300, null);
select pg_temp.expect_text('CPN-05#2.3 바로 등록해도 만든다', pg_temp.codes('cd-new'), '300 300');
select pg_temp.expect_text('CPN-05#2.3 코드는 헷갈리는 글자 없는 영문과 숫자 16자리다',
  (select count(*)::text from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id
    where c.slug = 'cd-new' and cc.code !~ '^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){3}$'), '0');

update public.coupons set title = 'cd-new 2' where slug = 'cd-new';
select pg_temp.expect_text('CPN-05#1.5 등록 뒤에 고쳐도 코드를 더 만들지 않는다', pg_temp.codes('cd-new'), '300 300');

insert into public.coupons (title, discount_amount, slug, grant_type, code, max_redemptions)
values ('cd-shared', 1000, 'cd-shared', 'auto', 'CDSHARED', 10);
select pg_temp.expect_text('모양이 없는 쿠폰은 코드를 만들지 않는다', pg_temp.codes('cd-shared'), '0 0');

select pg_temp.expect_check('등록한 쿠폰의 발행 수량은 바꾸지 못한다',
  $q$update public.coupons set max_redemptions = 6 where slug = 'cd-draft'$q$);
select pg_temp.expect_check('등록한 쿠폰은 임시저장으로 되돌리지 못한다',
  $q$update public.coupons set is_draft = true, is_active = false where slug = 'cd-draft'$q$);
select pg_temp.expect_check('등록한 쿠폰의 코드 모양은 바꾸지 못한다',
  $q$update public.coupons set code_shape = null where slug = 'cd-draft'$q$);
select pg_temp.expect_check('등록하지 않은 쿠폰을 무작위 코드로 바꾸지 못한다',
  $q$update public.coupons set code_shape = 'random', code = null where slug = 'cd-shared'$q$);

select pg_temp.expect_check('발행 수량 없이 등록하지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_uses_per_user)
     values ('x', 1000, 'cd-x', 'auto', 'random', null)$q$);
select pg_temp.expect_check('코드가 10000개를 넘지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions, max_uses_per_user)
     values ('x', 1000, 'cd-x', 'auto', 'random', 10001, null)$q$);
select pg_temp.expect_check('공용 코드 칸과 함께 쓰지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code, code_shape, max_redemptions, max_uses_per_user)
     values ('x', 1000, 'cd-x', 'auto', 'XCODE', 'random', 1, null)$q$);
select pg_temp.expect_check('지급형과 함께 쓰지 못한다',
  $q$insert into public.coupons (title, discount_amount, slug, grant_type, code_shape, max_redemptions)
     values ('x', 1000, 'cd-x', 'granted', 'random', 1)$q$);

select pg_temp.expect_text('코드 표는 브라우저 역할이 읽지 못한다',
  format('%s %s',
    has_table_privilege('anon', 'public.coupon_codes', 'select'),
    has_table_privilege('authenticated', 'public.coupon_codes', 'select')), 'f f');

-- 결제: 코드 하나는 한 번만 쓴다.
create function pg_temp.as_user(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.mk_user(p_email text, p_member_type text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data)
  values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email, '',
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb
  );
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, 'user', p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set member_type = excluded.member_type, time_zone = excluded.time_zone;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid) on commit drop;
insert into fx values
  ('student', pg_temp.mk_user('code-student@t.local', 'student')),
  ('parent', pg_temp.mk_user('code-parent@t.local', 'parent'));
insert into public.parent_child_links (parent_id, student_id, status, responded_at)
select (select v from fx where k = 'parent'), (select v from fx where k = 'student'), 'approved', now();

create function pg_temp.mk_order(p_id text) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount, customer_email, created_at,
    student_profile_id, parent_profile_id, approval_status, requested_at
  ) values (
    p_id, (select v from fx where k = 'parent'), 'pending', p_id, 10000, 0, 10000, 'code@t.local', now(),
    (select v from fx where k = 'student'), (select v from fx where k = 'parent'), 'requested', now()
  );
end $$;
select pg_temp.mk_order('code-order-1');
select pg_temp.mk_order('code-order-2');
select pg_temp.mk_order('code-order-3');

create temp table cd (n int primary key, id uuid, code text) on commit drop;
insert into cd
select row_number() over (order by cc.code), cc.id, cc.code
  from public.coupon_codes cc join public.coupons c on c.id = cc.coupon_id
 where c.slug = 'cd-draft';

create function pg_temp.by_code(p_n int, p_order text) returns text
language sql as $$
  select coalesce((
    select format('%s %s %s %s', u.id = (select id from cd where n = p_n), u.eligible, u.discount_amount, coalesce(u.reason, '-'))
      from public.fn_coupon_by_code(
        ' ' || lower((select code from cd where n = p_n)) || ' ', 10000,
        (select v from fx where k = 'student'), p_order) u), 'none')
$$;

create function pg_temp.approve(p_order text, p_id uuid) returns text
language sql as $$
  select format('%s %s %s', r.discount_amount, r.amount, cardinality(r.skipped_coupon_ids))
    from public.fn_respond_enrollment(p_order, true, null, array[p_id]) r
$$;

select pg_temp.as_user((select v from fx where k = 'parent'));
select pg_temp.expect_text('CPN-05#3.1 코드를 넣으면 그 코드로 쿠폰을 찾는다', pg_temp.by_code(1, 'code-order-1'), 't t 1000 -');
select pg_temp.expect_text('CPN-05#3.1 무작위 코드 쿠폰은 쿠폰 목록에 싣지 않는다',
  (select count(*)::text
     from public.fn_usable_coupons(10000, (select v from fx where k = 'student'), 'code-order-1') u
     join public.coupons c on c.id = u.id where c.code_shape = 'random'), '0');
select pg_temp.expect_text('CPN-05#3.1 쿠폰 id 로는 적용하지 못한다',
  pg_temp.approve('code-order-3', (select id from public.coupons where slug = 'cd-draft')), '0 10000 1');
select pg_temp.expect_text('CPN-05#3.1 코드로 찾은 쿠폰을 승인에 적용한다',
  pg_temp.approve('code-order-1', (select id from cd where n = 1)), '1000 9000 0');
select pg_temp.expect_text('CPN-05#3.1 사용 이력에 쓴 코드를 남긴다',
  (select format('%s %s', c.slug, cr.code_id = (select id from cd where n = 1))
     from public.coupon_redemptions cr join public.coupons c on c.id = cr.coupon_id
    where cr.order_id = 'code-order-1'), 'cd-draft t');
select pg_temp.expect_text('CPN-05#3.1 쓴 코드는 다시 쓸 수 없다고 알린다', pg_temp.by_code(1, 'code-order-2'), 't f 1000 already_used');
select pg_temp.expect_text('CPN-05#3.1 쓴 코드는 승인에도 적용하지 않는다',
  pg_temp.approve('code-order-2', (select id from cd where n = 1)), '0 10000 1');
select pg_temp.expect_text('CPN-05#3.1 같은 쿠폰의 다른 코드는 쓸 수 있다', pg_temp.by_code(2, 'code-order-1'), 't t 1000 -');
select pg_temp.expect_check_unique('CPN-05#3.1 코드 하나의 살아 있는 사용은 하나다',
  format($q$insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_amount, code_id)
            select coupon_id, user_id, 'code-order-2', 1000, code_id from public.coupon_redemptions where order_id = 'code-order-1'$q$));

-- 공개 읽기: 코드 발행 쿠폰은 코드를 받은 사람의 것이라 목록으로 드러내지 않는다.
select pg_temp.mk_user('code-other@t.local', 'parent');
insert into fx select 'other', id from auth.users where email = 'code-other@t.local';
grant select on fx to anon, authenticated;
create temp table seen (k text primary key, v text) on commit drop;
grant insert on seen to anon, authenticated;

set local role anon;
insert into seen select 'anon', coalesce(string_agg(slug, ','), '-') from public.coupons where slug in ('cd-draft', 'cd-new');
reset role;
select pg_temp.as_user((select v from fx where k = 'parent'));
set local role authenticated;
insert into seen select 'redeemer', coalesce(string_agg(slug, ','), '-') from public.coupons where slug in ('cd-draft', 'cd-new');
reset role;
select pg_temp.as_user((select v from fx where k = 'other'));
set local role authenticated;
insert into seen select 'other', coalesce(string_agg(slug, ','), '-') from public.coupons where slug in ('cd-draft', 'cd-new');
reset role;

select pg_temp.expect_text('CPN-05#3.1 비로그인은 무작위 코드 쿠폰을 읽지 못한다', (select v from seen where k = 'anon'), '-');
select pg_temp.expect_text('CPN-05#3.1 쓴 적 없는 고객은 읽지 못한다', (select v from seen where k = 'other'), '-');
select pg_temp.expect_text('CPN-05#3.1 코드를 쓴 고객은 자기가 쓴 쿠폰만 읽는다', (select v from seen where k = 'redeemer'), 'cd-draft');

rollback;
