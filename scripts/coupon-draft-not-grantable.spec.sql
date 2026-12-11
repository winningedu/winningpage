-- =====================================================================
-- 임시저장 쿠폰은 지급할 수 없다 (CPN-01#12: 임시저장은 수정, 종료하기, 복제만)
--
-- 실행: 마이그레이션이 전부 적용된 스택에서
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/coupon-draft-not-grantable.spec.sql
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
  values (v_id, p_email, p_role, p_member_type, p_email, 'Asia/Seoul')
  on conflict (id) do update
    set role = excluded.role, member_type = excluded.member_type,
        name = excluded.name, time_zone = excluded.time_zone;
  return v_id;
end $$;

create temp table fx (k text primary key, v text) on commit drop;
insert into fx
select 'admin', pg_temp.mk_user('cdng-admin@t.local', 'admin', null)::text
union all select 'user', pg_temp.mk_user('cdng-user@t.local', 'user', 'student')::text;

-- 임시저장 쿠폰은 지급이 거절된다(coupon_not_grantable, WC004). 지급 행도 남지 않는다.
do $$
declare
  v_user uuid := (select v::uuid from fx where k = 'user');
  v_draft uuid;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user, is_draft, is_active)
  values ('cdng-draft', 1000, 'cdng-draft', 'granted', 1, true, false)
  returning id into v_draft;

  perform pg_temp.as_user((select v::uuid from fx where k = 'admin'));
  perform pg_temp.expect_error('임시저장 쿠폰 지급은 WC004',
    format('select public.fn_grant_coupon(%L, %L)', v_draft, v_user), 'WC004');
  perform pg_temp.expect_text('임시저장 쿠폰의 지급 행 수',
    (select count(*)::text from public.coupon_grants where coupon_id = v_draft), '0');
end $$;

-- 등록한 발급형 쿠폰은 전과 같이 지급되고, 다시 지급해도 같은 행이다(멱등).
do $$
declare
  v_user uuid := (select v::uuid from fx where k = 'user');
  v_coupon uuid;
  v_first bigint;
  v_second bigint;
begin
  insert into public.coupons (title, discount_amount, slug, grant_type, max_uses_per_user)
  values ('cdng-live', 1000, 'cdng-live', 'granted', 1)
  returning id into v_coupon;

  perform pg_temp.as_user((select v::uuid from fx where k = 'admin'));
  select id into v_first from public.fn_grant_coupon(v_coupon, v_user);
  select id into v_second from public.fn_grant_coupon(v_coupon, v_user);
  perform pg_temp.expect_text('등록한 쿠폰 지급은 같은 행', v_second::text, v_first::text);
end $$;

-- 관리자가 아니면 임시저장 여부와 무관하게 42501 이다(가드 순서 불변).
do $$
declare
  v_user uuid := (select v::uuid from fx where k = 'user');
  v_coupon uuid := (select id from public.coupons where slug = 'cdng-draft');
begin
  perform pg_temp.as_user(v_user);
  perform pg_temp.expect_error('비관리자는 42501',
    format('select public.fn_grant_coupon(%L, %L)', v_coupon, v_user), '42501');
end $$;

-- 사용(결제) 쪽: 임시저장은 켜질 수 없고(CHECK), 가입 시 자동 지급 대상에서도 빠진다.
do $$
declare
  v_user uuid := (select v::uuid from fx where k = 'user');
  v_signup uuid;
begin
  perform pg_temp.expect_error('임시저장 쿠폰은 is_active 를 켤 수 없다',
    $q$update public.coupons set is_active = true where slug = 'cdng-draft'$q$, '23514');

  insert into public.coupons (title, discount_amount, slug, grant_type, grant_on_signup, max_uses_per_user, is_draft, is_active)
  values ('cdng-signup-draft', 1000, 'cdng-signup-draft', 'granted', true, 1, true, false)
  returning id into v_signup;
  perform public.fn_grant_signup_coupons_for_user(v_user);
  perform pg_temp.expect_text('가입 자동 지급은 임시저장을 건너뛴다',
    (select count(*)::text from public.coupon_grants where coupon_id = v_signup), '0');
end $$;

rollback;
