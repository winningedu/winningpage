-- 임시저장 쿠폰(is_draft)은 지급할 수 없다(CPN-01#12: 임시저장은 수정, 종료하기, 복제만).
-- fn_grant_coupon 은 is_draft 보다 먼저 만들어져 이 값을 보지 않았다. 시그니처, 소유자, 권한, 나머지 동작은 그대로 두고
-- 임시저장이면 조건형이거나 없는 쿠폰과 같은 errcode=WC004(coupon_not_grantable)로 거절한다.
-- 사용(결제) 쪽은 따로 막을 곳이 없다: coupons_draft_inactive_check 가 임시저장 행의 is_active 를 막고,
-- 쿠폰 판정 함수와 가입 시 자동 지급은 is_active 가 켜진 행만 쓴다.

CREATE OR REPLACE FUNCTION "public"."fn_grant_coupon"("p_coupon_id" "uuid", "p_user_id" "uuid") RETURNS "public"."coupon_grants"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_grant_type text;
  v_is_draft   boolean;
  v_tz         text;
  v_row        public.coupon_grants;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  select c.grant_type, c.is_draft into v_grant_type, v_is_draft
    from public.coupons c
   where c.id = p_coupon_id;

  if coalesce(v_grant_type, '') <> 'granted' or coalesce(v_is_draft, false) then
    raise exception 'coupon_not_grantable' using errcode = 'WC004';
  end if;

  -- 사용 완료(redeemed) 가드 — 20260823000001 원문 그대로.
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

ALTER FUNCTION "public"."fn_grant_coupon"("p_coupon_id" "uuid", "p_user_id" "uuid") OWNER TO "postgres";

COMMENT ON FUNCTION "public"."fn_grant_coupon"("p_coupon_id" "uuid", "p_user_id" "uuid") IS '관리자 전용. 발급형 쿠폰을 한 사용자에게 발급한다(멱등 — 이미 살아있는 발급이 있으면 그 행을 그대로 반환). 발급분 기한은 사용자 현지 오늘 + fn_coupon_grant_valid_months() 개월(20260825000010). 이 사용자가 해당 쿠폰 정책을 이미 max_uses_per_user 만큼 사용 완료했으면 errcode=WC005(재발급 차단, 2026-08-20). 조건형이거나 없거나 임시저장(is_draft)인 쿠폰이면 errcode=WC004. 관리자가 아니면 42501.';

REVOKE ALL ON FUNCTION "public"."fn_grant_coupon"("p_coupon_id" "uuid", "p_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."fn_grant_coupon"("p_coupon_id" "uuid", "p_user_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."fn_grant_coupon"("p_coupon_id" "uuid", "p_user_id" "uuid") TO "service_role";
