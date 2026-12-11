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
    case
      when c.no_expiry then null
      when c.valid_days is not null then v_today + c.valid_days
      else (v_today + (public.fn_coupon_grant_valid_months() || ' months')::interval)::date
    end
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
