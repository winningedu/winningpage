-- =====================================================================
-- 자동발급 쿠폰의 발급 조건과 발급분 기한 (CPN-03#3.3, #7.4, #7.5)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-issue-condition.spec.sql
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

create function pg_temp.mk_user(p_email text, p_role text, p_member_type text)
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
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, p_role, p_member_type, p_email, 'Pacific/Kiritimati')
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type,
        name = excluded.name, time_zone = excluded.time_zone;
  return v_id;
end $$;


-- 가입 쿠폰의 "발급받은 날부터 N일"은 받은 고객의 시간대로 발급일을 정해 date 로 저장한다(CPN-03#7.5).
do $$
declare
  v_user uuid := pg_temp.mk_user('cic-days@t.local', 'user', 'parent');
  v_coupon uuid;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, grant_on_signup, max_uses_per_user, valid_days)
  values ('cic-days', 1000, 'cic-days', 'granted', true, 1, 30)
  returning id into v_coupon;

  perform public.fn_grant_signup_coupons_for_user(v_user);
  perform pg_temp.expect_text('N일 쿠폰의 발급분 기한은 고객의 오늘 + N일',
    (select valid_until::text from public.coupon_grants where coupon_id = v_coupon and user_id = v_user),
    (public.fn_local_date(now(), 'Pacific/Kiritimati') + 30)::text);
end $$;

-- "제한 없음"은 기한이 없는 발급분을 만든다(CPN-03#7.4).
do $$
declare
  v_user uuid := pg_temp.mk_user('cic-none@t.local', 'user', 'parent');
  v_none uuid;
  v_unset uuid;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, grant_on_signup, max_uses_per_user, no_expiry)
  values ('cic-none', 1000, 'cic-none', 'granted', true, 1, true)
  returning id into v_none;
  -- 이 마이그레이션 전부터 있던 가입 쿠폰(두 값 모두 없음)은 알림톡 승인 문안의 6개월을 지킨다.
  insert into public.coupons (title, discount_amount, slug, grant_type, grant_on_signup, max_uses_per_user)
  values ('cic-unset', 1000, 'cic-unset', 'granted', true, 1)
  returning id into v_unset;

  perform public.fn_grant_signup_coupons_for_user(v_user);
  perform pg_temp.expect_text('제한 없음 쿠폰의 발급분 기한은 없다',
    (select coalesce(valid_until::text, 'none') from public.coupon_grants where coupon_id = v_none and user_id = v_user),
    'none');
  perform pg_temp.expect_text('기한을 정한 적 없는 기존 가입 쿠폰은 6개월 (CPN-03#7.8)',
    (select valid_until::text from public.coupon_grants where coupon_id = v_unset and user_id = v_user),
    (public.fn_local_date(now(), 'Pacific/Kiritimati') + interval '6 months')::date::text);
end $$;

-- 제한 없음과 N일은 함께 저장할 수 없다.
do $$
begin
  begin
    insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, valid_days, no_expiry)
    values ('cic-both', 1000, 'cic-both', 'granted', 1, 30, true);
  exception when check_violation then
    raise notice '[PASS] 제한 없음과 N일 동시 저장은 23514';
    return;
  end;
  raise exception '[FAIL] 제한 없음과 N일이 함께 저장됐다';
end $$;

-- 발행 대상이 있는 쿠폰은 자동발급 조건을 두지 않는다(CPN-02#3, CPN-03#3).
do $$
begin
  begin
    insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, grant_on_first_order, target_type)
    values ('cic-target', 1000, 'cic-target', 'granted', 1, true, 'all');
  exception when check_violation then
    raise notice '[PASS] 발행 대상과 첫 주문 조건 동시 저장은 23514';
    return;
  end;
  raise exception '[FAIL] 발행 대상과 첫 주문 조건이 함께 저장됐다';
end $$;

-- 학부모의 첫 주문이 결제 완료되면 "첫 주문 완료" 쿠폰이 들어간다(CPN-03#3.3).
create function pg_temp.mk_order(p_id text, p_payer uuid, p_student uuid, p_is_test boolean default false) returns void
language plpgsql as $$
begin
  insert into public.orders (id, user_id, parent_profile_id, student_profile_id, status, approval_method,
    approval_status, responded_at, list_amount, discount_amount, amount, customer_email)
  values (p_id, p_payer,
    case when p_payer = p_student then null else p_payer end, p_student, 'pending',
    case when p_payer = p_student then 'self' else 'parent_pays' end,
    'approved', now(), 1000, 0, 1000, 'cic@t.local');
  update public.orders set status = 'paid', paid_at = now(), is_test_payment = p_is_test where id = p_id;
end $$;

create function pg_temp.mk_first_order_coupon(p_slug text) returns uuid
language sql as $$
  insert into public.coupons (title, discount_amount, slug, grant_type, grant_on_first_order, max_uses_per_user, valid_days)
  values (p_slug, 1000, p_slug, 'granted', true, 1, 30)
  returning id;
$$;

do $$
declare
  v_parent uuid := pg_temp.mk_user('cic-first-p@t.local', 'user', 'parent');
  v_student uuid := pg_temp.mk_user('cic-first-s@t.local', 'user', 'student');
  v_coupon uuid := pg_temp.mk_first_order_coupon('cic-first');
begin
  perform pg_temp.mk_order('cic-first-1', v_parent, v_student);
  perform pg_temp.expect_text('첫 주문 결제 완료면 학부모에게 발급(기한은 발급일 + N일) (CPN-03#3.3)',
    (select granted_by || ' ' || valid_until::text from public.coupon_grants where coupon_id = v_coupon and user_id = v_parent),
    'event ' || (public.fn_local_date(now(), 'Pacific/Kiritimati') + 30)::text);
end $$;

-- 두 번째 주문부터는 "첫 주문 완료"가 아니다. 환불한 첫 주문도 첫 주문이다.
do $$
declare
  v_parent uuid := pg_temp.mk_user('cic-second-p@t.local', 'user', 'parent');
  v_student uuid := pg_temp.mk_user('cic-second-s@t.local', 'user', 'student');
  v_coupon uuid;
begin
  perform pg_temp.mk_order('cic-second-1', v_parent, v_student);
  update public.orders set status = 'refunded' where id = 'cic-second-1';
  v_coupon := pg_temp.mk_first_order_coupon('cic-second');
  perform pg_temp.mk_order('cic-second-2', v_parent, v_student);
  perform pg_temp.expect_text('두 번째 결제에는 발급하지 않는다',
    (select count(*)::text from public.coupon_grants where coupon_id = v_coupon and user_id = v_parent), '0');
end $$;

-- 자동발급 쿠폰은 학부모에게만 준다. 학생이 직접 낸 첫 주문에는 발급하지 않는다.
do $$
declare
  v_student uuid := pg_temp.mk_user('cic-self-s@t.local', 'user', 'student');
  v_coupon uuid := pg_temp.mk_first_order_coupon('cic-self');
begin
  perform pg_temp.mk_order('cic-self-1', v_student, v_student);
  perform pg_temp.expect_text('학생 본인 결제에는 발급하지 않는다',
    (select count(*)::text from public.coupon_grants where coupon_id = v_coupon and user_id = v_student), '0');
end $$;

-- 테스트 결제를 격리하는 곳에서는 테스트 주문이 첫 주문이 아니다.
insert into public.app_settings (key, value) values ('test_payments_sandbox', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;

do $$
declare
  v_parent uuid := pg_temp.mk_user('cic-test-p@t.local', 'user', 'parent');
  v_student uuid := pg_temp.mk_user('cic-test-s@t.local', 'user', 'student');
  v_coupon uuid := pg_temp.mk_first_order_coupon('cic-test');
begin
  perform pg_temp.mk_order('cic-test-1', v_parent, v_student, true);
  perform pg_temp.expect_text('보류한 테스트 결제에는 발급하지 않는다',
    (select count(*)::text from public.coupon_grants where coupon_id = v_coupon and user_id = v_parent), '0');
  perform pg_temp.mk_order('cic-test-2', v_parent, v_student);
  perform pg_temp.expect_text('보류한 테스트 결제 뒤의 첫 실결제에는 발급한다',
    (select count(*)::text from public.coupon_grants where coupon_id = v_coupon and user_id = v_parent), '1');
end $$;

update public.app_settings set value = 'false'::jsonb where key = 'test_payments_sandbox';

-- 쿠폰 발급이 실패해도 결제 완료는 남는다.
create function pg_temp.fail_grant() returns trigger language plpgsql as $$
begin
  raise exception 'grant_boom';
end $$;
create trigger cic_fail_grant before insert on public.coupon_grants
for each row execute function pg_temp.fail_grant();

do $$
declare
  v_parent uuid := pg_temp.mk_user('cic-fail-p@t.local', 'user', 'parent');
  v_student uuid := pg_temp.mk_user('cic-fail-s@t.local', 'user', 'student');
begin
  perform pg_temp.mk_first_order_coupon('cic-fail');
  perform pg_temp.mk_order('cic-fail-1', v_parent, v_student);
  perform pg_temp.expect_text('발급 실패에도 주문은 paid',
    (select status from public.orders where id = 'cic-fail-1'), 'paid');
end $$;

drop trigger cic_fail_grant on public.coupon_grants;

rollback;
