-- =====================================================================
-- 지정 기록이 없으면 바꾼 함수의 결과가 그대로다 (U2)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/premium-noop.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 단언 실패는 예외로 터진다.
-- =====================================================================
begin;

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
      raise exception '[FAIL] %: sqlstate % (%), want %', t, v_state, sqlerrm, want;
    end if;
    raise notice '[PASS] % = %', t, want;
    return;
  end;
  raise exception '[FAIL] %: 예외가 나지 않았다, want %', t, want;
end $$;

create function pg_temp.expect(t text, got anyelement, want anyelement) returns void
language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '[FAIL] %: got %, want %', t, got, want;
  end if;
  raise notice '[PASS] % = %', t, coalesce(want::text, 'null');
end $$;

create function pg_temp.mk_user(p_email text, p_type text default 'student') returns uuid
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
  insert into public.profiles (id, name, role, email, time_zone, member_type)
  values (v_id, p_email, 'user', p_email, 'Asia/Kathmandu', p_type)
  on conflict (id) do update set member_type = excluded.member_type, name = excluded.name;
  return v_id;
end $$;

grant execute on function pg_temp.expect_error(text, text, text) to anon, authenticated, service_role;

create temp table fx (k text primary key, v uuid);
grant select on fx to anon, authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from fx where k = p_k $$;
create function pg_temp.act_as(p_k text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_k), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.mk_coupon(p_k text, p_first boolean, p_after30 boolean) returns void language plpgsql as $$
declare
  v uuid;
begin
  insert into public.coupons (title, slug, grant_type, max_uses_per_user, discount_type, discount_amount, min_amount,
    is_active, is_draft, no_expiry, grant_on_first_order, grant_after_30_days)
  values (p_k, 'pn-' || p_k, 'granted', 1, 'amount', 1000, 0, true, false, true, p_first, p_after30)
  returning id into v;
  insert into fx values (p_k, v);
end $$;
create function pg_temp.mk_order(p_id text, p_parent text, p_student text) returns void language sql as $$
  insert into public.orders (id, user_id, parent_profile_id, student_profile_id, status, list_amount, discount_amount, amount,
    customer_email, approval_method, approval_status, responded_at)
  values (p_id, pg_temp.id(p_parent), pg_temp.id(p_parent), pg_temp.id(p_student), 'pending', 1000, 0, 1000,
    'pn@test.local', 'parent_pays', 'approved', now())
$$;
create function pg_temp.grants(p_coupon text, p_user text) returns integer language sql as $$
  select count(*)::integer from public.coupon_grants where coupon_id = pg_temp.id(p_coupon) and user_id = pg_temp.id(p_user)
$$;

insert into fx values ('admin', pg_temp.mk_user('pn-admin@test.local', null)),
  ('mom', pg_temp.mk_user('pn-mom@test.local', 'parent')),
  ('kid', pg_temp.mk_user('pn-kid@test.local')),
  ('leaver', pg_temp.mk_user('pn-leaver@test.local')),
  ('payer', pg_temp.mk_user('pn-payer@test.local', 'parent'));
update public.profiles set role = 'admin' where id = pg_temp.id('admin');
insert into public.parent_child_links (parent_id, student_id, status) values (pg_temp.id('mom'), pg_temp.id('kid'), 'approved');
-- 프로그램 행은 데이터라 로컬과 CI 에는 없다.
insert into public.programs (program_key, name, sort_order) values ('diagnose', '학습진단', 1) on conflict (program_key) do nothing;
insert into public.program_access_grants (profile_id, program_key, granted_by, granted_by_actor, granted_sessions, starts_at)
  values (pg_temp.id('kid'), 'diagnose', 'admin', pg_temp.id('admin'), 1, now() - interval '1 day');

select pg_temp.act_as('mom');
select pg_temp.expect('자녀 목록은 이용 내역을 준다',
  (select services -> 0 ->> 'program_key' from public.fn_parent_children() where student_profile_id = pg_temp.id('kid')), 'diagnose');

-- 관리자 발급 쿠폰
select pg_temp.mk_coupon('manual', false, false);
select pg_temp.act_as('admin');
select public.fn_grant_coupon(pg_temp.id('manual'), pg_temp.id('kid'));
select public.fn_grant_coupon(pg_temp.id('manual'), pg_temp.id('mom'));
select pg_temp.expect('학생에게 발급된다', pg_temp.grants('manual', 'kid'), 1);
select pg_temp.expect('학부모에게 발급된다', pg_temp.grants('manual', 'mom'), 1);
select set_config('request.jwt.claims', '', true);

-- 첫 주문 쿠폰
select pg_temp.mk_coupon('first', true, false);
select pg_temp.mk_order('pn-order-1', 'mom', 'kid');
update public.orders set status = 'paid', paid_at = now() - interval '30 days' where id = 'pn-order-1';
select pg_temp.expect('첫 주문 쿠폰이 학부모에게 나간다', pg_temp.grants('first', 'mom'), 1);

-- 30일 쿠폰
select pg_temp.mk_coupon('after30', false, true);
select public.fn_grant_after_30_days_coupons(now());
select pg_temp.expect('30일 쿠폰이 학부모에게 나간다', pg_temp.grants('after30', 'mom'), 1);

-- 탈퇴
select pg_temp.expect('결제 기록이 없으면 지운다', public.fn_delete_account(pg_temp.id('leaver')), 'deleted');
select pg_temp.expect('프로필 행이 없다', (select count(*)::integer from public.profiles where id = pg_temp.id('leaver')), 0);
select pg_temp.mk_order('pn-order-2', 'payer', 'kid');
select pg_temp.expect('결제 기록이 있으면 익명화한다', public.fn_delete_account(pg_temp.id('payer')), 'anonymized');
select pg_temp.expect('익명화한 행은 이름이 비고 비활성이다',
  (select name is null and not is_active from public.profiles where id = pg_temp.id('payer')), true);

-- 학적 수정과 반 변경 신청. 알림 표가 생기기 전에도 도는 단언만 둔다.
insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
  values ('PNQQQQQQ', 'pn-school', '서울', '학교', 'B', 'Asia/Kathmandu', 2026);
insert into fx select 'S', id from public.tenants where code = 'PNQQQQQQ';
insert into public.classes (tenant_id, school_year, grade, name) values
  (pg_temp.id('S'), 2026, '고1', '1'), (pg_temp.id('S'), 2026, '고1', '2');
insert into fx select 'C' || name, id from public.classes where tenant_id = pg_temp.id('S');
insert into fx values ('pupil', pg_temp.mk_user('pn-pupil@test.local'));
update public.profiles set tenant_id = pg_temp.id('S') where id = pg_temp.id('pupil');
insert into public.student_enrollments (tenant_id, student_id, school_year, grade, class_id, number)
  values (pg_temp.id('S'), pg_temp.id('pupil'), 2026, '고1', pg_temp.id('C1'), 1);

select pg_temp.expect('학적 수정은 다음 version 을 돌려준다',
  (select version from public.fn_enrollment_update(pg_temp.id('pupil'), 1, '고1', pg_temp.id('C2'), 2::smallint,
     'admin_direct', 'correction', null, pg_temp.id('admin'), pg_temp.id('S'))), 2);
select pg_temp.expect('학적과 이력이 남는다',
  (select e.class_id = pg_temp.id('C2') and e.number = 2 and c.status = 'applied' and c.from_class_id = pg_temp.id('C1')
     from public.student_enrollments e
     join public.enrollment_changes c on c.student_id = e.student_id and c.base_version = 1
    where e.student_id = pg_temp.id('pupil')), true);

select pg_temp.act_as('pupil');
insert into fx select 'request', public.fn_request_enrollment_change(null, null, '1', null);
select set_config('request.jwt.claims', '', true);
select pg_temp.expect('반 변경 신청은 대기 행을 만든다',
  (select status = 'pending' and to_class_id = pg_temp.id('C1') and base_version = 2
     from public.enrollment_changes where id = pg_temp.id('request')), true);

rollback;
