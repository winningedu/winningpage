-- "서비스 이용 30일 이후" 자동발급(CPN-03#3.6 부터 #3.9). 학부모의 첫 결제일부터 30일째에 하루 한 번 크론이 발급한다.

alter table public.coupons add column grant_after_30_days boolean not null default false;
alter table public.coupons add constraint coupons_grant_after_30_days_check
  check (not grant_after_30_days
    or (grant_type = 'granted' and not grant_on_signup and not grant_on_first_order and target_type is null));

-- 등록 시각. 임시저장을 등록한 때, 처음부터 등록이면 만든 때다. 30일째가 이보다 앞이면 주지 않는다(CPN-03#3.8).
-- 기존 줄은 created_at 이다. 데이터 문 대신 타입 변경의 USING 으로 채운다.
alter table public.coupons add column registered_at timestamp with time zone;
alter table public.coupons alter column registered_at type timestamp with time zone using created_at;
alter table public.coupons alter column registered_at set default now();
alter table public.coupons alter column registered_at set not null;

create function public.fn_coupons_stamp_registered_at() returns trigger
language plpgsql
set search_path to ''
as $$
begin
  new.registered_at := now();
  return new;
end;
$$;

create trigger coupons_stamp_registered_at_trg
before update of is_draft on public.coupons
for each row when (old.is_draft and not new.is_draft)
execute function public.fn_coupons_stamp_registered_at();

-- 첫 결제는 "첫 주문 완료"와 같은 정의다(결제 시각이 있는 주문, 보류한 테스트 결제 제외). 날짜는 학부모 시간대로 센다.
-- 등록일 이후의 30일째만 보므로 크론이 거른 날은 다음 실행이 메운다. 발급 줄이 있으면(회수 포함) 다시 주지 않는다.
create function public.fn_grant_after_30_days_coupons(p_now timestamp with time zone default now()) returns integer
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_granted integer := 0;
begin
  with first_paid as (
    select o.user_id, min(o.paid_at) as paid_at
      from public.orders o
     where o.paid_at is not null
       and not public.fn_test_payment_held(o.is_test_payment)
     group by o.user_id
  ), due as (
    select p.id as user_id,
           public.fn_local_date(f.paid_at, p.time_zone) + 30 as day30,
           public.fn_local_date(p_now, p.time_zone) as today,
           p.time_zone
      from first_paid f
      join public.profiles p on p.id = f.user_id and p.member_type = 'parent'
  )
  insert into public.coupon_grants (coupon_id, user_id, granted_by, valid_until)
  select c.id, d.user_id, 'event',
         public.fn_coupon_issue_valid_until(c.no_expiry, c.valid_days, d.today)
    from due d
    join public.coupons c
      on c.grant_type = 'granted'
     and c.grant_after_30_days
     and c.is_active
     and not c.is_draft
     and (c.valid_until is null or c.valid_until >= d.today)
     and d.day30 >= public.fn_local_date(c.registered_at, d.time_zone)
   where d.day30 <= d.today
     and not exists (
       select 1 from public.coupon_grants g where g.coupon_id = c.id and g.user_id = d.user_id
     )
  on conflict (coupon_id, user_id) where revoked_at is null do nothing;

  get diagnostics v_granted = row_count;

  return v_granted;
end;
$$;

revoke all on function public.fn_coupons_stamp_registered_at() from public;
revoke all on function public.fn_coupons_stamp_registered_at() from anon;
revoke all on function public.fn_coupons_stamp_registered_at() from authenticated;
revoke all on function public.fn_grant_after_30_days_coupons(timestamp with time zone) from public;
revoke all on function public.fn_grant_after_30_days_coupons(timestamp with time zone) from anon;
revoke all on function public.fn_grant_after_30_days_coupons(timestamp with time zone) from authenticated;
grant execute on function public.fn_grant_after_30_days_coupons(timestamp with time zone) to service_role;
