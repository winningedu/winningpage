-- =====================================================================
-- UTC 전환 U4b-coupon: 쿠폰 기한 판정과 발급 기한이 쿠폰 사용자의 시간대를 쓰는지
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/utc-coupon-zone.spec.sql
--
-- 전체가 한 트랜잭션이고 마지막에 ROLLBACK 한다. 어떤 데이터도 남기지
-- 않는다. 단언 실패는 예외로 터져 psql 이 비정상 종료(ON_ERROR_STOP)한다.
--
-- 시간 축: now() 를 고정할 수 없으므로 "지금 현지 날짜가 항상 다른" 두 시간대를
-- 쓴다. Pacific/Pago_Pago(UTC-11)와 Pacific/Kiritimati(UTC+14)는 25시간
-- 차이라 현지 날짜가 항상 하루 이상 벌어진다. Asia/Seoul 은 기존 결과 불변 확인용.
-- =====================================================================
begin;

create function pg_temp.expect_bool(t text, got boolean, want boolean) returns void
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

-- 회원 생성 + 시간대 지정.
create function pg_temp.mk_user(p_email text, p_role text, p_member_type text, p_tz text)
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
  values (v_id, p_email, p_role, p_member_type, p_email, p_tz)
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type,
        name = excluded.name, time_zone = excluded.time_zone;
  return v_id;
end $$;

-- 발급형 쿠폰 1장과 사용자에게 valid_until 로 발급한 grant 1건.
create function pg_temp.mk_grant(p_slug text, p_user uuid, p_until date) returns uuid
language plpgsql as $$
declare
  v_coupon uuid;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user)
  values (p_slug, 1000, p_slug, 'granted', 1)
  returning id into v_coupon;
  insert into public.coupon_grants (coupon_id, user_id, granted_by, valid_until)
  values (v_coupon, p_user, 'admin', p_until);
  return v_coupon;
end $$;

create temp table fx (k text primary key, v text) on commit drop;

-- 사용자 3명: 서울 / 사모아(UTC-11) / 키리바시(UTC+14)
insert into fx
select 'seoul', pg_temp.mk_user('cz-seoul@t.local', 'user', 'student', 'Asia/Seoul')::text
union all select 'pago', pg_temp.mk_user('cz-pago@t.local', 'user', 'student', 'Pacific/Pago_Pago')::text
union all select 'kiri', pg_temp.mk_user('cz-kiri@t.local', 'user', 'student', 'Pacific/Kiritimati')::text;

-- ---------------------------------------------------------------------
-- fn_coupon_is_granted: 발급분 기한(date, 포함)은 사용자 현지 오늘과 비교한다
-- ---------------------------------------------------------------------
do $$
declare
  v_seoul uuid := (select v::uuid from fx where k = 'seoul');
  v_pago  uuid := (select v::uuid from fx where k = 'pago');
  v_kiri  uuid := (select v::uuid from fx where k = 'kiri');
  v_pago_today  date := public.fn_local_date(now(), 'Pacific/Pago_Pago');
  v_seoul_today date := public.fn_local_date(now(), 'Asia/Seoul');
  c uuid;
begin
  -- 기한 = 사모아 오늘: 사모아 사용자는 마지막 날이라 유효, 키리바시 사용자는 이미 지났다.
  c := pg_temp.mk_grant('cz-g-pago', v_pago, v_pago_today);
  perform pg_temp.expect_bool('is_granted 사모아 마지막 날 유효', public.fn_coupon_is_granted(c, v_pago), true);
  c := pg_temp.mk_grant('cz-g-kiri', v_kiri, v_pago_today);
  perform pg_temp.expect_bool('is_granted 키리바시는 같은 기한이 이미 지남', public.fn_coupon_is_granted(c, v_kiri), false);
  -- 서울: 기존 결과 불변(오늘까지 유효, 어제까지면 무효).
  c := pg_temp.mk_grant('cz-g-seoul-ok', v_seoul, v_seoul_today);
  perform pg_temp.expect_bool('is_granted 서울 마지막 날 유효', public.fn_coupon_is_granted(c, v_seoul), true);
  c := pg_temp.mk_grant('cz-g-seoul-ng', v_seoul, v_seoul_today - 1);
  perform pg_temp.expect_bool('is_granted 서울 어제 기한은 무효', public.fn_coupon_is_granted(c, v_seoul), false);
end $$;

-- ---------------------------------------------------------------------
-- fn_grant_coupon / fn_grant_signup_coupons_for_user: 발급 기한 = 사용자 현지 오늘 + N개월
-- ---------------------------------------------------------------------
insert into fx select 'admin', pg_temp.mk_user('cz-admin@t.local', 'admin', null, 'Asia/Seoul')::text;

do $$
declare
  v_seoul uuid := (select v::uuid from fx where k = 'seoul');
  v_pago  uuid := (select v::uuid from fx where k = 'pago');
  v_kiri  uuid := (select v::uuid from fx where k = 'kiri');
  v_months int := public.fn_coupon_grant_valid_months();
  v_coupon uuid;
  v_until date;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user)
  values ('cz-admin-grant', 1000, 'cz-admin-grant', 'granted', 1)
  returning id into v_coupon;

  perform pg_temp.as_user((select v::uuid from fx where k = 'admin'));
  perform public.fn_grant_coupon(v_coupon, v_seoul);
  perform public.fn_grant_coupon(v_coupon, v_pago);
  perform public.fn_grant_coupon(v_coupon, v_kiri);

  select valid_until into v_until from public.coupon_grants where coupon_id = v_coupon and user_id = v_seoul;
  perform pg_temp.expect_text('grant_coupon 서울 = 서울 오늘 + N개월', v_until::text,
    ((public.fn_local_date(now(), 'Asia/Seoul') + (v_months || ' months')::interval)::date)::text);
  select valid_until into v_until from public.coupon_grants where coupon_id = v_coupon and user_id = v_pago;
  perform pg_temp.expect_text('grant_coupon 사모아 = 사모아 오늘 + N개월', v_until::text,
    ((public.fn_local_date(now(), 'Pacific/Pago_Pago') + (v_months || ' months')::interval)::date)::text);
  select valid_until into v_until from public.coupon_grants where coupon_id = v_coupon and user_id = v_kiri;
  perform pg_temp.expect_text('grant_coupon 키리바시 = 키리바시 오늘 + N개월', v_until::text,
    ((public.fn_local_date(now(), 'Pacific/Kiritimati') + (v_months || ' months')::interval)::date)::text);

  perform pg_temp.expect_error('grant_coupon 프로필 없는 사용자는 예외',
    format('select public.fn_grant_coupon(%L, %L)', v_coupon, gen_random_uuid()), 'P0002');
end $$;

do $$
declare
  v_seoul uuid := (select v::uuid from fx where k = 'seoul');
  v_pago  uuid := (select v::uuid from fx where k = 'pago');
  v_kiri  uuid := (select v::uuid from fx where k = 'kiri');
  v_months int := public.fn_coupon_grant_valid_months();
  v_coupon uuid;
  v_until date;
begin
  -- 쿠폰 자체 기한 = 사모아 오늘: 사모아 사용자는 가입 발급을 받고 키리바시 사용자는 못 받는다.
  insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, grant_on_signup, valid_until)
  values ('cz-signup', 1000, 'cz-signup', 'granted', 1, true, public.fn_local_date(now(), 'Pacific/Pago_Pago'))
  returning id into v_coupon;

  perform public.fn_grant_signup_coupons_for_user(v_pago);
  perform public.fn_grant_signup_coupons_for_user(v_kiri);

  select valid_until into v_until from public.coupon_grants where coupon_id = v_coupon and user_id = v_pago;
  perform pg_temp.expect_text('signup 사모아 = 사모아 오늘 + N개월', v_until::text,
    ((public.fn_local_date(now(), 'Pacific/Pago_Pago') + (v_months || ' months')::interval)::date)::text);
  perform pg_temp.expect_bool('signup 키리바시는 쿠폰 기한이 지나 발급 없음',
    exists (select 1 from public.coupon_grants where coupon_id = v_coupon and user_id = v_kiri), false);

  perform pg_temp.expect_error('signup 프로필 없는 사용자는 예외',
    format('select public.fn_grant_signup_coupons_for_user(%L)', gen_random_uuid()), 'P0002');
end $$;

-- ---------------------------------------------------------------------
-- fn_usable_coupons / fn_coupon_by_code: 쿠폰 사용자(학생) 현지 오늘로 만료를 판정한다
-- ---------------------------------------------------------------------
insert into fx
select 'par-seoul', pg_temp.mk_user('cz-par-seoul@t.local', 'user', 'parent', 'Asia/Seoul')::text
union all select 'par-pago', pg_temp.mk_user('cz-par-pago@t.local', 'user', 'parent', 'Pacific/Pago_Pago')::text
union all select 'par-kiri', pg_temp.mk_user('cz-par-kiri@t.local', 'user', 'parent', 'Pacific/Kiritimati')::text;

insert into public.parent_child_links (parent_id, student_id, status, responded_at)
select (select v::uuid from fx where k = 'par-' || s.k), (select v::uuid from fx where k = s.k), 'approved', now()
  from (values ('seoul'), ('pago'), ('kiri')) as s(k);

do $$
declare
  v_pago_today  date := public.fn_local_date(now(), 'Pacific/Pago_Pago');
  v_seoul_today date := public.fn_local_date(now(), 'Asia/Seoul');
  v_c_pago  uuid;
  v_c_seoul uuid;
  v_c_seoul_old uuid;
  r record;
begin
  -- 사모아 오늘이 마지막 날인 쿠폰 / 서울 오늘이 마지막 날인 쿠폰 / 서울 어제가 마지막 날인 쿠폰
  insert into public.coupons (title, discount_amount, slug, code, grant_type, valid_until)
  values ('cz-u-pago', 1000, 'cz-u-pago', 'czupago', 'auto', v_pago_today) returning id into v_c_pago;
  insert into public.coupons (title, discount_amount, slug, code, grant_type, valid_until)
  values ('cz-u-seoul', 1000, 'cz-u-seoul', 'czuseoul', 'auto', v_seoul_today) returning id into v_c_seoul;
  insert into public.coupons (title, discount_amount, slug, code, grant_type, valid_until)
  values ('cz-u-seoul-old', 1000, 'cz-u-seoul-old', 'czuseoulold', 'auto', v_seoul_today - 1) returning id into v_c_seoul_old;

  -- 사모아 학생: 사모아 마지막 날 쿠폰이 유효
  perform pg_temp.as_user((select v::uuid from fx where k = 'pago'));
  select * into r from public.fn_usable_coupons(10000, null, null) u where u.id = v_c_pago;
  perform pg_temp.expect_bool('usable 사모아 학생 사모아 마지막 날 eligible', r.eligible, true);
  select * into r from public.fn_coupon_by_code('czupago', 10000, null, null);
  perform pg_temp.expect_bool('by_code 사모아 학생 사모아 마지막 날 eligible', r.eligible, true);

  -- 키리바시 학생: 같은 쿠폰이 이미 만료
  perform pg_temp.as_user((select v::uuid from fx where k = 'kiri'));
  select * into r from public.fn_usable_coupons(10000, null, null) u where u.id = v_c_pago;
  perform pg_temp.expect_text('usable 키리바시 학생 expired', r.reason, 'expired');
  perform pg_temp.expect_bool('usable 키리바시 학생 not eligible', r.eligible, false);
  select * into r from public.fn_coupon_by_code('czupago', 10000, null, null);
  perform pg_temp.expect_text('by_code 키리바시 학생 expired', r.reason, 'expired');

  -- 서울 학생: 기존 결과 불변
  perform pg_temp.as_user((select v::uuid from fx where k = 'seoul'));
  select * into r from public.fn_usable_coupons(10000, null, null) u where u.id = v_c_seoul;
  perform pg_temp.expect_bool('usable 서울 학생 서울 마지막 날 eligible', r.eligible, true);
  select * into r from public.fn_usable_coupons(10000, null, null) u where u.id = v_c_seoul_old;
  perform pg_temp.expect_text('usable 서울 학생 어제 기한 expired', r.reason, 'expired');
  select * into r from public.fn_coupon_by_code('czuseoul', 10000, null, null);
  perform pg_temp.expect_bool('by_code 서울 학생 서울 마지막 날 eligible', r.eligible, true);
  select * into r from public.fn_coupon_by_code('czuseoulold', 10000, null, null);
  perform pg_temp.expect_text('by_code 서울 학생 어제 기한 expired', r.reason, 'expired');
end $$;

-- ---------------------------------------------------------------------
-- fn_respond_enrollment: 승인 시 쿠폰 만료 판정이 학생 현지 오늘이다
-- ---------------------------------------------------------------------
create function pg_temp.mk_pending_order(p_id text, p_parent uuid, p_student uuid) returns void
language plpgsql as $$
begin
  insert into public.orders (
    id, user_id, status, order_name, list_amount, discount_amount, amount,
    customer_email, created_at,
    student_profile_id, parent_profile_id,
    approval_status, requested_at
  ) values (
    p_id, p_parent, 'pending', p_id, 100000, 0, 100000,
    'spec@test.local', now(),
    p_student, p_parent,
    'requested', now()
  );
end $$;

do $$
declare
  v_pago_today date := public.fn_local_date(now(), 'Pacific/Pago_Pago');
  v_c uuid;
  r record;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, valid_until)
  values ('cz-r-pago', 5000, 'cz-r-pago', 'auto', v_pago_today) returning id into v_c;

  perform pg_temp.mk_pending_order('cz-ord-pago', (select v::uuid from fx where k = 'par-pago'), (select v::uuid from fx where k = 'pago'));
  perform pg_temp.mk_pending_order('cz-ord-kiri', (select v::uuid from fx where k = 'par-kiri'), (select v::uuid from fx where k = 'kiri'));

  -- 사모아 학생 주문: 사모아 마지막 날 쿠폰이 적용된다.
  perform pg_temp.as_user((select v::uuid from fx where k = 'par-pago'));
  select * into r from public.fn_respond_enrollment('cz-ord-pago', true, null, array[v_c]);
  perform pg_temp.expect_bool('respond 사모아 쿠폰 적용', v_c = any (r.applied_coupon_ids), true);

  -- 키리바시 학생 주문: 같은 쿠폰이 이미 만료라 건너뛴다.
  perform pg_temp.as_user((select v::uuid from fx where k = 'par-kiri'));
  select * into r from public.fn_respond_enrollment('cz-ord-kiri', true, null, array[v_c]);
  perform pg_temp.expect_bool('respond 키리바시 쿠폰 건너뜀', v_c = any (r.skipped_coupon_ids), true);
  perform pg_temp.expect_bool('respond 키리바시 쿠폰 미적용', v_c = any (r.applied_coupon_ids), false);
end $$;

-- ---------------------------------------------------------------------
-- 쿠폰은 다른 쿠폰과 함께 쓰지 못한다(CPN-02#6). stackable 이 켜진 채 남은 쿠폰도
-- 승인 때는 할인액이 가장 큰 한 장만 적용한다.
-- ---------------------------------------------------------------------
do $$
declare
  v_parent uuid := (select v::uuid from fx where k = 'par-pago');
  v_big uuid;
  v_small uuid;
  r record;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, stackable)
  values ('cz-one-big', 5000, 'cz-one-big', 'auto', true) returning id into v_big;
  insert into public.coupons (title, discount_amount, slug, grant_type, stackable)
  values ('cz-one-small', 3000, 'cz-one-small', 'auto', true) returning id into v_small;

  perform pg_temp.mk_pending_order('cz-ord-one', v_parent, (select v::uuid from fx where k = 'pago'));
  perform pg_temp.as_user(v_parent);
  select * into r from public.fn_respond_enrollment('cz-ord-one', true, null, array[v_small, v_big]);

  perform pg_temp.expect_text('respond 는 큰 쿠폰 한 장만 적용', r.applied_coupon_ids::text, array[v_big]::text);
  perform pg_temp.expect_text('respond 는 나머지 쿠폰을 건너뜀', r.skipped_coupon_ids::text, array[v_small]::text);
  perform pg_temp.expect_text('respond 할인은 한 장 값', r.discount_amount::text, '5000');
  perform pg_temp.expect_text('respond 사용 이력은 한 건',
    (select count(*) from public.coupon_redemptions where order_id = 'cz-ord-one')::text, '1');
end $$;

-- 인자 기본값 때문에 직접 호출이 모호한 옛 오버로드까지 포함해, 쿠폰 함수 본문에
-- 서울 시간대 하드코딩이 남지 않았는지 본다.
do $$
begin
  perform pg_temp.expect_text('쿠폰 함수 본문에 Asia/Seoul 없음',
    coalesce((
      select string_agg(p.oid::regprocedure::text, ', ')
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
       where p.proname in ('fn_coupon_by_code', 'fn_coupon_is_granted', 'fn_usable_coupons',
                           'fn_grant_coupon', 'fn_grant_signup_coupons_for_user',
                           'fn_respond_enrollment', 'fn_complete_refund')
         and p.prosrc like '%Asia/Seoul%'
    ), ''), '');
end $$;

rollback;
