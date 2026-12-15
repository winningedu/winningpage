-- =====================================================================
-- 지정 발행 쿠폰의 발행 대상: 전체 고객, 특정 그룹, 특정 고객 (CPN-02#3, CPN-02-1)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-target.spec.sql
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
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
end $$;

create function pg_temp.mk_user(p_email text, p_role text, p_member_type text, p_tenant uuid)
returns uuid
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
  insert into public.profiles (id, name, role, member_type, email, time_zone, tenant_id)
  values (v_id, p_email, p_role, p_member_type, p_email, 'Asia/Seoul', p_tenant)
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type, tenant_id = excluded.tenant_id,
        name = excluded.name, time_zone = excluded.time_zone;
  return v_id;
end $$;

create temp table fx (k text primary key, v uuid) on commit drop;

insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
values ('CTGTAAAA', 'ctgt-a', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')), -- tz-literal-ok: 테스트 기관의 시간대
       ('CTGTBBBB', 'ctgt-b', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')), -- tz-literal-ok: 테스트 기관의 시간대
       ('CTGTCCCC', 'ctgt-c', '서울', '학교', 'B', 'Asia/Seoul', public.fn_school_year(now(), 'Asia/Seoul')); -- tz-literal-ok: 테스트 기관의 시간대
insert into fx select 't_' || right(name, 1), id from public.tenants where name like 'ctgt-%';

insert into fx
select 'admin', pg_temp.mk_user('ctgt-admin@t.local', 'admin', null, null)
union all select 'student_a', pg_temp.mk_user('ctgt-a@t.local', 'user', 'student', (select v from fx where k = 't_a'))
union all select 'student_b', pg_temp.mk_user('ctgt-b@t.local', 'user', 'student', (select v from fx where k = 't_b'))
union all select 'student_c', pg_temp.mk_user('ctgt-c@t.local', 'user', 'student', (select v from fx where k = 't_c'))
union all select 'loner', pg_temp.mk_user('ctgt-loner@t.local', 'user', 'student', null)
union all select 'parent', pg_temp.mk_user('ctgt-parent@t.local', 'user', 'parent', null);

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
select (select v from fx where k = 'parent'), v, 'approved', now() from fx where k = 'loner';

create function pg_temp.u(p_k text) returns uuid
language sql as $$ select v from fx where k = p_k $$;

create function pg_temp.mk_coupon(p_slug text, p_type text, p_tenants uuid[], p_customer uuid)
returns uuid
language sql as $$
  insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, target_type, target_tenant_ids, target_customer_id)
  values (p_slug, 1000, p_slug, 'granted', 1, p_type, p_tenants, p_customer)
  returning id
$$;

create function pg_temp.granted(p_slug text, p_user text) returns text
language sql as $$
  select public.fn_coupon_is_granted((select id from public.coupons where slug = p_slug), pg_temp.u(p_user))::text
$$;

select pg_temp.mk_coupon('ctgt-all', 'all', null, null);
select pg_temp.mk_coupon('ctgt-group', 'group', array[pg_temp.u('t_a'), pg_temp.u('t_b')], null);
select pg_temp.mk_coupon('ctgt-customer', 'customer', null, pg_temp.u('loner'));

-- 전체 고객: 로그인한 고객 누구나 쓰고, 비로그인은 못 쓴다.
select pg_temp.expect_text('전체 고객: 학생', pg_temp.granted('ctgt-all', 'student_c'), 'true');
select pg_temp.expect_text('전체 고객: 소속 없는 고객', pg_temp.granted('ctgt-all', 'loner'), 'true');
select pg_temp.expect_text('전체 고객: 비로그인', pg_temp.granted('ctgt-all', 'nobody'), 'false');

-- 특정 그룹: 고른 소속(여러 개)에 속한 고객만 쓴다.
select pg_temp.expect_text('특정 그룹: 소속 a', pg_temp.granted('ctgt-group', 'student_a'), 'true');
select pg_temp.expect_text('특정 그룹: 소속 b', pg_temp.granted('ctgt-group', 'student_b'), 'true');
select pg_temp.expect_text('특정 그룹: 다른 소속', pg_temp.granted('ctgt-group', 'student_c'), 'false');
select pg_temp.expect_text('특정 그룹: 소속 없음', pg_temp.granted('ctgt-group', 'loner'), 'false');

-- 특정 고객: 고른 한 명만 쓴다. 고객 식별자는 anon 이 읽는 coupons 에 남지 않는다.
select pg_temp.expect_text('특정 고객: 그 고객', pg_temp.granted('ctgt-customer', 'loner'), 'true');
select pg_temp.expect_text('특정 고객: 다른 고객', pg_temp.granted('ctgt-customer', 'student_a'), 'false');
select pg_temp.expect_text('특정 고객 식별자는 coupons 에 남지 않는다',
  (select coalesce(target_customer_id::text, 'null') from public.coupons where slug = 'ctgt-customer'), 'null');
select pg_temp.expect_text('anon 은 대상 고객 표를 못 읽는다',
  has_table_privilege('anon', 'public.coupon_target_users', 'select')::text, 'false');
select pg_temp.expect_text('authenticated 는 대상 고객 표를 못 읽는다',
  has_table_privilege('authenticated', 'public.coupon_target_users', 'select')::text, 'false');

-- 결제 화면의 쿠폰 목록에도 같은 판정이 든다(학생 loner 와 연결된 학부모).
select pg_temp.as_user(pg_temp.u('loner'));
select pg_temp.expect_text('사용 가능 쿠폰에 대상 쿠폰이 든다',
  (select string_agg(c.slug, ',' order by c.slug)
     from public.fn_usable_coupons(10000, null, null) f join public.coupons c on c.id = f.id
    where f.eligible and c.slug like 'ctgt-%'),
  'ctgt-all,ctgt-customer');

-- 대상을 바꾸면 옛 고객은 지워진다. 고객을 다시 보내지 않는 수정은 고객을 남긴다.
update public.coupons set target_type = 'customer' where slug = 'ctgt-customer';
select pg_temp.expect_text('고객 없이 수정하면 대상 고객이 남는다', pg_temp.granted('ctgt-customer', 'loner'), 'true');
update public.coupons set target_type = 'customer', target_customer_id = pg_temp.u('student_a') where slug = 'ctgt-customer';
select pg_temp.expect_text('바꾼 고객', pg_temp.granted('ctgt-customer', 'student_a'), 'true');
select pg_temp.expect_text('옛 고객', pg_temp.granted('ctgt-customer', 'loner'), 'false');
update public.coupons set target_type = 'all' where slug = 'ctgt-customer';
select pg_temp.expect_text('전체로 바꾸면 대상 고객 행이 없다',
  (select count(*)::text from public.coupon_target_users
    where coupon_id = (select id from public.coupons where slug = 'ctgt-customer')), '0');

-- 잘못된 대상은 저장되지 않는다.
select pg_temp.expect_error('특정 그룹은 소속이 있어야 한다',
  $q$select pg_temp.mk_coupon('ctgt-x', 'group', '{}', null)$q$, '23514');
select pg_temp.expect_error('없는 소속은 받지 않는다',
  $q$select pg_temp.mk_coupon('ctgt-x', 'group', array[gen_random_uuid()], null)$q$, '23503');
select pg_temp.expect_error('특정 고객은 고객이 있어야 한다',
  $q$select pg_temp.mk_coupon('ctgt-x', 'customer', null, null)$q$, '23514');
select pg_temp.expect_error('없는 고객은 받지 않는다',
  $q$select pg_temp.mk_coupon('ctgt-x', 'customer', null, gen_random_uuid())$q$, '23503');
select pg_temp.expect_error('대상은 발급형 쿠폰에만 둔다',
  $q$update public.coupons set grant_type = 'auto', max_uses_per_user = null where slug = 'ctgt-all'$q$, '23514');
select pg_temp.expect_error('가입 발급 쿠폰에는 대상을 두지 않는다',
  $q$update public.coupons set grant_on_signup = true where slug = 'ctgt-all'$q$, '23514');

-- 대상이 있는 쿠폰은 손으로 더 지급하지 못한다(특정 고객은 한 명).
select pg_temp.as_user(pg_temp.u('admin'));
select pg_temp.expect_error('대상 쿠폰 수동 지급은 WC004',
  format('select public.fn_grant_coupon(%L, %L)',
    (select id from public.coupons where slug = 'ctgt-group'), pg_temp.u('student_c')), 'WC004');

rollback;
