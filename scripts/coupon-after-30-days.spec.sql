-- =====================================================================
-- "서비스 이용 30일 이후" 자동발급 (CPN-03#3.2, #3.3, #3.6, #3.7, #3.8, #3.9, #3.10)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-after-30-days.spec.sql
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

-- UTC+14 라 UTC 날짜와 학부모의 날짜가 갈린다.
create function pg_temp.mk_user(p_email text, p_member_type text default 'parent') returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, 'x', now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb);
  insert into public.profiles (id, name, role, member_type, email, time_zone)
  values (v_id, p_email, 'user', p_member_type, p_email, 'Pacific/Kiritimati')
  on conflict (id) do update
    set member_type = excluded.member_type, name = excluded.name, time_zone = excluded.time_zone;
  return v_id;
end $$;

create function pg_temp.mk_order(p_id text, p_parent uuid, p_paid_at timestamptz, p_is_test boolean default false) returns void
language plpgsql as $$
declare
  v_student uuid := pg_temp.mk_user(p_id || '-s@t.local', 'student');
begin
  insert into public.orders (id, user_id, parent_profile_id, student_profile_id, status, approval_method,
    approval_status, responded_at, list_amount, discount_amount, amount, customer_email)
  values (p_id, p_parent, p_parent, v_student, 'pending', 'parent_pays', 'approved', now(), 1000, 0, 1000, 'a30@t.local');
  update public.orders set status = 'paid', paid_at = p_paid_at, is_test_payment = p_is_test where id = p_id;
end $$;

create function pg_temp.mk_coupon(p_slug text, p_registered timestamptz default '2026-11-01Z') returns uuid
language sql as $$
  insert into public.coupons (title, discount_amount, slug, grant_type, grant_after_30_days, max_uses_per_user, valid_days, registered_at)
  values (p_slug, 1000, p_slug, 'granted', true, 1, 30, p_registered)
  returning id;
$$;

create function pg_temp.grants(p_coupon uuid, p_user uuid) returns text
language sql as $$
  select count(*)::text from public.coupon_grants where coupon_id = p_coupon and user_id = p_user;
$$;

-- 12월 1일(학부모 시간대) 결제는 12월 31일에 받는다. 첫날은 세지 않는다.
do $$
declare
  v_parent uuid := pg_temp.mk_user('a30-day@t.local');
  v_coupon uuid := pg_temp.mk_coupon('a30-day');
begin
  perform pg_temp.mk_order('a30-day-1', v_parent, '2026-11-30 12:00Z');
  perform pg_temp.mk_order('a30-day-2', v_parent, '2026-12-20 00:00Z');
  perform public.fn_grant_after_30_days_coupons('2026-12-30 09:00Z');
  perform pg_temp.expect_text('29일째에는 주지 않는다 (CPN-03#3.6)', pg_temp.grants(v_coupon, v_parent), '0');
  perform public.fn_grant_after_30_days_coupons('2026-12-30 11:00Z');
  perform pg_temp.expect_text('학부모 시간대의 12월 31일에 준다 (CPN-03#3.6, #3.7, #3.3)', pg_temp.grants(v_coupon, v_parent), '1');
  perform pg_temp.expect_text('발급분 기한은 학부모의 오늘 + N일',
    (select granted_by || ' ' || valid_until::text from public.coupon_grants where coupon_id = v_coupon and user_id = v_parent),
    'event 2027-01-30');
end $$;

-- 첫 결제는 테스트 결제를 뺀 가장 이른 결제다.
insert into public.app_settings (key, value) values ('test_payments_sandbox', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;

do $$
declare
  v_parent uuid := pg_temp.mk_user('a30-test@t.local');
  v_coupon uuid := pg_temp.mk_coupon('a30-test');
begin
  perform pg_temp.mk_order('a30-test-1', v_parent, '2026-11-01 00:00Z', true);
  perform pg_temp.mk_order('a30-test-2', v_parent, '2026-12-01 00:00Z');
  perform public.fn_grant_after_30_days_coupons('2026-12-15 00:00Z');
  perform pg_temp.expect_text('보류한 테스트 결제는 첫 결제가 아니다 (CPN-03#3.6)', pg_temp.grants(v_coupon, v_parent), '0');
end $$;

update public.app_settings set value = 'false'::jsonb where key = 'test_payments_sandbox';

-- 학생에게는 주지 않는다. 학생이 직접 낸 결제는 학부모의 결제가 아니다.
do $$
declare
  v_parent uuid := pg_temp.mk_user('a30-none@t.local');
  v_student uuid := pg_temp.mk_user('a30-none-s@t.local', 'student');
  v_coupon uuid := pg_temp.mk_coupon('a30-none');
begin
  perform public.fn_grant_after_30_days_coupons('2027-03-01Z');
  perform pg_temp.expect_text('결제가 없는 학부모에게는 주지 않는다', pg_temp.grants(v_coupon, v_parent), '0');
  perform pg_temp.expect_text('학생에게는 주지 않는다', pg_temp.grants(v_coupon, v_student), '0');
end $$;

-- 시간대는 비거나 틀린 값으로 저장할 수 없다. 저장된 값으로 센다.
do $$
declare
  v_parent uuid := pg_temp.mk_user('a30-tz@t.local');
begin
  begin
    update public.profiles set time_zone = null where id = v_parent;
  exception when not_null_violation then
    raise notice '[PASS] 시간대 없는 학부모는 저장할 수 없다 (CPN-03#3.7)';
    return;
  end;
  raise exception '[FAIL] 시간대가 비워졌다';
end $$;

-- 30일째가 쿠폰 등록일(학부모 시간대) 전이면 주지 않는다.
do $$
declare
  v_parent uuid := pg_temp.mk_user('a30-reg@t.local');
  v_late uuid;
  v_same uuid;
begin
  -- 30일째는 2026-12-31. 등록 시각의 학부모 날짜는 각각 2027-01-01, 2026-12-31 이다.
  perform pg_temp.mk_order('a30-reg-1', v_parent, '2026-11-30 12:00Z');
  v_late := pg_temp.mk_coupon('a30-reg-late', '2026-12-31 11:00Z');
  v_same := pg_temp.mk_coupon('a30-reg-same', '2026-12-31 09:00Z');
  perform public.fn_grant_after_30_days_coupons('2027-01-10Z');
  perform pg_temp.expect_text('등록 전에 지난 30일째는 소급하지 않는다 (CPN-03#3.8)', pg_temp.grants(v_late, v_parent), '0');
  perform pg_temp.expect_text('30일째가 등록일이면 준다 (CPN-03#3.8)', pg_temp.grants(v_same, v_parent), '1');
end $$;

-- 건너뛴 날은 다음에 메우고, 회수한 학부모에게는 다시 주지 않는다.
do $$
declare
  v_parent uuid := pg_temp.mk_user('a30-skip@t.local');
  v_coupon uuid := pg_temp.mk_coupon('a30-skip');
begin
  perform pg_temp.mk_order('a30-skip-1', v_parent, '2026-12-01 00:00Z');
  perform public.fn_grant_after_30_days_coupons('2027-01-20Z');
  perform public.fn_grant_after_30_days_coupons('2027-01-21Z');
  perform pg_temp.expect_text('건너뛴 날을 메우고 한 번만 준다 (CPN-03#3.9)', pg_temp.grants(v_coupon, v_parent), '1');
  update public.coupon_grants set revoked_at = now() where coupon_id = v_coupon and user_id = v_parent;
  perform public.fn_grant_after_30_days_coupons('2027-01-22Z');
  perform pg_temp.expect_text('회수한 학부모에게 다시 주지 않는다 (CPN-03#3.9)', pg_temp.grants(v_coupon, v_parent), '1');
end $$;

-- 임시저장, 종료한 쿠폰은 주지 않는다. 임시저장을 등록하면 그때가 등록 시각이다.
do $$
declare
  v_parent uuid := pg_temp.mk_user('a30-state@t.local');
  v_draft uuid;
  v_ended uuid := pg_temp.mk_coupon('a30-ended');
begin
  perform pg_temp.mk_order('a30-state-1', v_parent, '2026-12-01 00:00Z');
  v_draft := pg_temp.mk_coupon('a30-draft', '2026-11-01Z');
  update public.coupons set is_draft = true, is_active = false where id = v_draft;
  update public.coupons set ended_at = now(), is_active = false where id = v_ended;
  perform public.fn_grant_after_30_days_coupons('2027-01-10Z');
  perform pg_temp.expect_text('임시저장 쿠폰은 주지 않는다', pg_temp.grants(v_draft, v_parent), '0');
  perform pg_temp.expect_text('종료한 쿠폰은 주지 않는다 (CPN-03#3.10)', pg_temp.grants(v_ended, v_parent), '0');
  update public.coupons set is_draft = false, is_active = true where id = v_draft;
  perform pg_temp.expect_text('등록한 시각이 registered_at 이다 (CPN-03#3.8)',
    (select (registered_at = now())::text from public.coupons where id = v_draft), 'true');
end $$;

-- 자동발급 조건은 한 쿠폰에 하나다(발급 대상은 신규 회원가입, 첫 주문 완료, 서비스 이용 30일 이후).
do $$
begin
  begin
    insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, grant_on_signup, grant_after_30_days)
    values ('a30-two', 1000, 'a30-two', 'granted', 1, true, true);
  exception when check_violation then
    raise notice '[PASS] 가입 조건과 30일 조건 동시 저장은 23514 (CPN-03#3.2)';
    return;
  end;
  raise exception '[FAIL] 조건 둘이 함께 저장됐다';
end $$;

do $$
begin
  perform pg_temp.expect_text('함수는 로그인 사용자가 부를 수 없다',
    (has_function_privilege('authenticated', 'public.fn_grant_after_30_days_coupons(timestamptz)', 'execute')
      or has_function_privilege('anon', 'public.fn_grant_after_30_days_coupons(timestamptz)', 'execute'))::text,
    'false');
end $$;

rollback;
