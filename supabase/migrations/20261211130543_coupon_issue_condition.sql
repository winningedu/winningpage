-- 자동발급 쿠폰의 발급 조건과 발급분 기한(CPN-03#3.3, #7.4, #7.5).
-- 함수의 권한은 create or replace 라 직전 값(20261123180742_grant_converge.sql, service_role 만)이 그대로 남는다.

-- "발급받은 날부터 N일"의 N. 상한은 date 계산이 넘치지 않게 하는 값이다.
alter table public.coupons add column valid_days integer;
alter table public.coupons add constraint coupons_valid_days_check
  check (valid_days between 1 and 36500);

-- "제한 없음". valid_days 와 no_expiry 가 모두 없는 행은 이 마이그레이션 전의 쿠폰이고 발급분 6개월을 그대로 쓴다.
alter table public.coupons add column no_expiry boolean not null default false;
alter table public.coupons add constraint coupons_no_expiry_check
  check (not (no_expiry and valid_days is not null));

-- "첫 주문 완료" 조건. 가입 조건(grant_on_signup)과 같은 모양이고 한 쿠폰의 조건은 하나다.
alter table public.coupons add column grant_on_first_order boolean not null default false;
alter table public.coupons add constraint coupons_grant_on_first_order_check
  check (not grant_on_first_order or (grant_type = 'granted' and not grant_on_signup));

-- 발급분 기한(CPN-03#7.4, #7.5). 제한 없음은 null, N일은 발급일 + N일이다.
create function public.fn_coupon_issue_valid_until(p_no_expiry boolean, p_valid_days integer, p_today date) returns date
language sql stable
set search_path to ''
as $$
  select case
    when p_no_expiry then null
    when p_valid_days is not null then p_today + p_valid_days
    else (p_today + (public.fn_coupon_grant_valid_months() || ' months')::interval)::date
  end;
$$;

create or replace function public.fn_grant_signup_coupons_for_user(p_user_id uuid) returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_tz      text;
  v_today   date;
  v_granted integer := 0;
begin
  if p_user_id is null then
    return 0;
  end if;

  select p.time_zone into v_tz from public.profiles p where p.id = p_user_id;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  v_today := public.fn_local_date(now(), v_tz);

  insert into public.coupon_grants (coupon_id, user_id, granted_by, valid_until)
  select
    c.id,
    p_user_id,
    'signup',
    public.fn_coupon_issue_valid_until(c.no_expiry, c.valid_days, v_today)
    from public.coupons c
   where c.grant_type = 'granted'
     and c.grant_on_signup = true
     and c.is_active = true
     and (c.valid_until is null or c.valid_until >= v_today)
  on conflict (coupon_id, user_id) where revoked_at is null do nothing;

  get diagnostics v_granted = row_count;

  return v_granted;
end;
$$;

-- 결제 완료 전환(승인, 웹훅, 가상계좌 입금이 모두 orders.status 갱신이다)과 같은 트랜잭션에서 결제자에게 발급한다.
create function public.fn_grant_first_order_coupons() returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_today date;
begin
  select public.fn_local_date(now(), p.time_zone) into v_today
    from public.profiles p where p.id = new.user_id and p.member_type = 'parent';
  -- 자동발급 쿠폰은 학부모에게만 준다(CPN-03#3).
  if not found then
    return null;
  end if;

  if public.fn_test_payment_held(new.is_test_payment) then
    return null;
  end if;

  -- 환불, 취소로 바뀐 결제 완료 주문도 지난 주문이다(paid_at 이 남는다).
  if exists (
    select 1 from public.orders o
     where o.user_id = new.user_id
       and o.id <> new.id
       and (o.status in ('paid', 'refunded') or o.paid_at is not null)
       and not public.fn_test_payment_held(o.is_test_payment)
  ) then
    return null;
  end if;

  insert into public.coupon_grants (coupon_id, user_id, granted_by, valid_until)
  select c.id, new.user_id, 'event',
    public.fn_coupon_issue_valid_until(c.no_expiry, c.valid_days, v_today)
    from public.coupons c
   where c.grant_type = 'granted'
     and c.grant_on_first_order
     and c.is_active
     and (c.valid_until is null or c.valid_until >= v_today)
  on conflict (coupon_id, user_id) where revoked_at is null do nothing;

  return null;
exception when others then
  -- 쿠폰 때문에 결제 확정이 되돌아가지 않게 한다. 실패는 경고로 남긴다.
  raise warning 'first_order_coupon_grant_failed order=% sqlstate=% message=%', new.id, sqlstate, sqlerrm;
  return null;
end;
$$;

create trigger orders_grant_first_order_coupons_trg
after update of status on public.orders
for each row when (new.status = 'paid' and old.status is distinct from 'paid')
execute function public.fn_grant_first_order_coupons();
