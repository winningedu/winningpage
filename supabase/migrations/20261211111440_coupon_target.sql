-- 지정 발행 쿠폰의 발행 대상: 전체 고객, 특정 그룹, 특정 고객 (CPN-02#3, CPN-02-1).
-- 대상은 지급 행을 만들어 두지 않고 쓰는 시점에 판정한다(fn_coupon_is_granted). 그래서 대상이 있는 쿠폰도 발급형(고객 한 사람이 한 번)이다.
-- 고객 식별자는 anon 이 읽는 coupons 에 두지 않는다. target_customer_id 는 저장할 때만 받는 칸이고 트리거가
-- coupon_target_users 로 옮긴 뒤 비운다. 한 문장이 쿠폰과 대상을 함께 저장한다.

alter table public.coupons add column target_type text;
alter table public.coupons add column target_tenant_ids uuid[];
alter table public.coupons add column target_customer_id uuid;

alter table public.coupons add constraint coupons_target_type_check
  check (target_type is null or (target_type in ('all', 'group', 'customer') and grant_type = 'granted' and not grant_on_signup));
alter table public.coupons add constraint coupons_target_tenants_check
  check (case when target_type is not distinct from 'group' then coalesce(cardinality(target_tenant_ids), 0) > 0 else target_tenant_ids is null end);

comment on column public.coupons.target_type is '지정 발행 쿠폰의 발행 대상(all 전체 고객, group 특정 그룹, customer 특정 고객). NULL 이면 대상을 두지 않는 쿠폰(수동 지급, 조건형, 가입 발급)이다.';
comment on column public.coupons.target_tenant_ids is '특정 그룹이 고른 소속(tenants.id). 이 소속의 고객(profiles.tenant_id)이 쓴다.';
comment on column public.coupons.target_customer_id is '저장할 때만 받는 칸이다. 트리거가 coupon_target_users 로 옮기고 NULL 로 비운다.';

-- 쿠폰 insert 의 BEFORE 트리거가 먼저 넣으므로 coupon_id 참조는 커밋 때 확인한다.
create table public.coupon_target_users (
  coupon_id uuid primary key references public.coupons (id) on delete cascade deferrable initially deferred,
  user_id uuid not null references public.profiles (id) on delete cascade
);

comment on table public.coupon_target_users is '특정 고객 쿠폰의 대상 고객. 한 쿠폰에 한 명이다. 서버(service_role)만 읽고, 쓰기는 coupons 의 트리거만 한다.';

alter table public.coupon_target_users enable row level security;
revoke all on table public.coupon_target_users from anon;
revoke all on table public.coupon_target_users from authenticated;
revoke all on table public.coupon_target_users from service_role;
grant select on table public.coupon_target_users to service_role;

create trigger trg_qa_admin_write_block before insert or delete or update on public.coupon_target_users for each statement execute function public.fn_block_qa_admin_write();

create function public.fn_coupon_save_target() returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if new.target_type is not distinct from 'group' and exists (
    select 1 from unnest(new.target_tenant_ids) as picked (id)
     where not exists (select 1 from public.tenants t where t.id = picked.id)
  ) then
    raise exception 'tenant_not_found' using errcode = '23503';
  end if;

  if new.target_type is distinct from 'customer' then
    delete from public.coupon_target_users where coupon_id = new.id;
  elsif new.target_customer_id is not null then
    insert into public.coupon_target_users (coupon_id, user_id)
    values (new.id, new.target_customer_id)
    on conflict (coupon_id) do update set user_id = excluded.user_id;
  elsif not exists (select 1 from public.coupon_target_users where coupon_id = new.id) then
    raise exception 'target_customer_required' using errcode = '23514';
  end if;

  new.target_customer_id := null;
  return new;
end;
$$;

revoke all on function public.fn_coupon_save_target() from public;
revoke all on function public.fn_coupon_save_target() from anon;
revoke all on function public.fn_coupon_save_target() from authenticated;

create trigger coupons_save_target before insert or update of target_type, target_tenant_ids, target_customer_id on public.coupons for each row execute function public.fn_coupon_save_target();

-- 발급 판정: 대상이 있는 쿠폰은 대상만, 그 밖의 발급형은 전과 같이 지급 행으로 판정한다.
CREATE OR REPLACE FUNCTION "public"."fn_coupon_is_granted"("p_coupon_id" "uuid", "p_user_id" "uuid") RETURNS boolean
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_grant_type     text;
  v_target_type    text;
  v_target_tenants uuid[];
  v_tz             text;
  v_tenant         uuid;
begin
  select c.grant_type, c.target_type, c.target_tenant_ids
    into v_grant_type, v_target_type, v_target_tenants
    from public.coupons c
   where c.id = p_coupon_id;

  if v_grant_type is null then
    return false;
  end if;
  if v_grant_type <> 'granted' then
    return true;
  end if;
  if p_user_id is null then
    return false;
  end if;

  select p.time_zone, p.tenant_id into v_tz, v_tenant from public.profiles p where p.id = p_user_id;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  if v_target_type = 'all' then
    return true;
  end if;
  if v_target_type = 'group' then
    return coalesce(v_tenant = any (v_target_tenants), false);
  end if;
  if v_target_type = 'customer' then
    return exists (
      select 1 from public.coupon_target_users u
       where u.coupon_id = p_coupon_id and u.user_id = p_user_id
    );
  end if;

  return exists (
    select 1
      from public.coupon_grants g
     where g.coupon_id = p_coupon_id
       and g.user_id = p_user_id
       and g.revoked_at is null
       -- 발급분 기한(20260825000010). NULL 이면 무기한: 이 컬럼이
       -- 생기기 전 발급분과 관리자 수기 발급이 여기 해당한다.
       and (g.valid_until is null
            or g.valid_until >= public.fn_local_date(now(), v_tz))
  );
end;
$$;

COMMENT ON FUNCTION "public"."fn_coupon_is_granted"("p_coupon_id" "uuid", "p_user_id" "uuid") IS '발급 판정 정본. 조건형(grant_type=auto)은 항상 true. 발급 대상(target_type)이 있으면 대상만 true(all 은 모든 고객, group 은 고른 소속의 고객, customer 는 고른 한 명). 대상이 없는 발급형은 coupon_grants 에 회수되지 않고 기한이 지나지 않은 발급 행이 있어야 true. 게스트(user_id NULL)는 발급형에서 항상 false. 없는 쿠폰은 false(fail-closed).';

-- 수동 지급: 대상이 있는 쿠폰은 지급하지 않는다(특정 고객은 한 명, 특정 그룹은 고른 소속만이다). 나머지는 20261211084524 그대로다.
CREATE OR REPLACE FUNCTION "public"."fn_grant_coupon"("p_coupon_id" "uuid", "p_user_id" "uuid") RETURNS "public"."coupon_grants"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_grant_type  text;
  v_is_draft    boolean;
  v_target_type text;
  v_tz          text;
  v_row         public.coupon_grants;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select c.grant_type, c.is_draft, c.target_type into v_grant_type, v_is_draft, v_target_type
    from public.coupons c
   where c.id = p_coupon_id;

  if coalesce(v_grant_type, '') <> 'granted' or coalesce(v_is_draft, false) or v_target_type is not null then
    raise exception 'coupon_not_grantable' using errcode = 'WC004';
  end if;

  -- 사용 완료(redeemed) 가드: 20260823000001 원문 그대로.
  if public.fn_coupon_is_redeemed(p_coupon_id, p_user_id) then
    raise exception 'coupon_already_redeemed' using errcode = 'WC005';
  end if;

  select p.time_zone into v_tz from public.profiles p where p.id = p_user_id;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  insert into public.coupon_grants (coupon_id, user_id, granted_by, valid_until)
  values (
    p_coupon_id,
    p_user_id,
    'admin',
    (public.fn_local_date(now(), v_tz)
       + (public.fn_coupon_grant_valid_months() || ' months')::interval)::date
  )
  on conflict (coupon_id, user_id) where revoked_at is null do nothing
  returning * into v_row;

  if v_row.id is null then
    select g.* into v_row
      from public.coupon_grants g
     where g.coupon_id = p_coupon_id
       and g.user_id = p_user_id
       and g.revoked_at is null;
  end if;

  return v_row;
end;
$$;
