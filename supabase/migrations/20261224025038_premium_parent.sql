-- 위닝프리미엄 1차. 이용 기간과 학부모 판정, 그 판정을 쓰는 곳.
-- 지정 기록이 없으면 함수 결과는 지금과 같다. 네 표의 학부모 직접 조회는 지정과 무관하게 없어진다.

-- 이용 기간 안: 열린 지정이고, 지정 기록 시간대로 시작일 0시부터 종료일이 끝날 때까지.
create function public.fn_premium_in_period(p_student uuid) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (
    select 1 from public.premium_designations d
     where d.student_id = p_student and d.released_at is null
       and now() >= public.fn_day_start(d.start_date, d.time_zone)
       and now() < public.fn_day_start(d.end_date + 1, d.time_zone)
  )
$$;

-- 학부모가 [p_from, p_to] 자료를 볼 수 있는가. 제한 구간은 시작일 0시부터 종료일 끝과 해제 시각 중
-- 이른 때까지이고 해제한 지정에도 남는다. 지금이나 자료 구간이 걸친 지정은 모두 통과해야 한다.
create function public.fn_premium_parent_can_view(p_parent uuid, p_student uuid, p_from timestamptz, p_to timestamptz)
returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(p_from <= p_to, false)
    and exists (
      select 1 from public.parent_child_links l
       where l.parent_id = p_parent and l.student_id = p_student and l.status = 'approved'
    )
    and not exists (
      select 1
        from public.premium_designations d
       cross join lateral (
         select public.fn_day_start(d.start_date, d.time_zone) as opens,
                least(public.fn_day_start(d.end_date + 1, d.time_zone), d.released_at) as closes
       ) w
       where d.student_id = p_student
         and w.opens < w.closes
         and ((now() >= w.opens and now() < w.closes) or (p_from < w.closes and p_to >= w.opens))
         and not coalesce(d.contract_parent_id = p_parent and d.parent_share_consent, false)
    )
$$;

-- 열린 지정의 학생과 계약 학부모는 쿠폰 발급에서 뺀다.
create function public.fn_premium_coupon_excluded(p_user uuid) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (
    select 1 from public.premium_designations d
     where d.released_at is null and (d.student_id = p_user or d.contract_parent_id = p_user)
  )
$$;

revoke all on function public.fn_premium_in_period(uuid) from public, anon, authenticated;
grant execute on function public.fn_premium_in_period(uuid) to service_role;
revoke all on function public.fn_premium_parent_can_view(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_premium_parent_can_view(uuid, uuid, timestamptz, timestamptz) to service_role;
revoke all on function public.fn_premium_coupon_excluded(uuid) from public, anon, authenticated;
grant execute on function public.fn_premium_coupon_excluded(uuid) to service_role;

CREATE OR REPLACE FUNCTION public.fn_parent_children()
 RETURNS TABLE(link_id uuid, student_profile_id uuid, link_status text, linked_at timestamp with time zone, student_name text, school_type text, school_name text, services jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_parent uuid := auth.uid();
begin
  if v_parent is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  return query
  select
    l.id,
    l.student_id,
    l.status,
    coalesce(l.responded_at, l.requested_at),
    p.name,
    p.school_type,
    p.school_name,
    case
      -- 수락 전에는 이용 내역을 보여주지 않는다(위 "반환 대상" 참고).
      when l.status <> 'approved' then '[]'::jsonb
      -- 프리미엄 이용 기간에는 계약 학부모이고 선택 동의가 있을 때만 이용 내역을 준다.
      when public.fn_premium_in_period(l.student_id)
        and not public.fn_premium_parent_can_view(v_parent, l.student_id, now(), now()) then '[]'::jsonb
      else coalesce((
        select jsonb_agg(
                 jsonb_build_object(
                   'program_key',      k.program_key,
                   'program_name',     pr.name,
                   'unlimited_period', case when k.program_key = 'diagnose' and s.live_count = 0 then false
                                             else s.unlimited_period end,
                   'expires_at',       case when k.program_key = 'diagnose' and s.live_count = 0 then null
                                             else s.expires_at end,
                   'quota_total',      case when k.program_key = 'diagnose' and s.live_count = 0 then 0
                                             else s.quota_total end,
                   'quota_used',       case when k.program_key = 'diagnose' and s.live_count = 0 then 0
                                             else s.quota_used end,
                   'remaining',        case when k.program_key = 'diagnose' and s.live_count = 0 then 0
                                             when s.quota_total is null then null
                                             else greatest(s.quota_total - s.quota_used, 0)
                                        end
                 )
                 order by pr.sort_order, k.program_key
               )
          from (
            -- (a) 기존 판정: live grant 가 있는 프로그램(전 프로그램 공통).
            select g.program_key
              from public.program_access_grants g
             where g.profile_id = l.student_id
               and g.revoked_at is null
               and (g.expires_at is null or g.expires_at > now())
            union
            -- (b) 학습진단만: 취소되지 않은 grant 이력이 있었음(만료 포함).
            select 'diagnose'
             where exists (
               select 1
                 from public.program_access_grants g2
                where g2.profile_id = l.student_id
                  and g2.program_key = 'diagnose'
                  and g2.revoked_at is null
             )
            union
            -- (c) 학습진단만: grant 없이도 리포트가 존재(무료진단 등).
            select 'diagnose'
             where exists (
               select 1
                 from public.diagnosis_reports dr
                where dr.profile_id = l.student_id
             )
          ) k
          join public.programs pr on pr.program_key = k.program_key
          cross join lateral public.fn_program_access_grants_summary(l.student_id, k.program_key) s
         where k.program_key = 'diagnose' or s.live_count > 0
      ), '[]'::jsonb)
    end
  from public.parent_child_links l
  join public.profiles p on p.id = l.student_id
  where l.parent_id = v_parent
    and l.status in ('pending', 'approved')
  order by coalesce(l.responded_at, l.requested_at) desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fn_grant_coupon(p_coupon_id uuid, p_user_id uuid)
 RETURNS coupon_grants
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

  if public.fn_premium_coupon_excluded(p_user_id) then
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
$function$;

CREATE OR REPLACE FUNCTION public.fn_grant_first_order_coupons()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_today date;
begin
  select public.fn_local_date(now(), p.time_zone) into v_today
    from public.profiles p where p.id = new.user_id and p.member_type = 'parent';
  -- 자동발급 쿠폰은 학부모에게만 준다(CPN-03#3).
  if not found then
    return null;
  end if;

  if public.fn_premium_coupon_excluded(new.user_id) then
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
$function$;

CREATE OR REPLACE FUNCTION public.fn_grant_after_30_days_coupons(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
     and not public.fn_premium_coupon_excluded(d.user_id)
     and not exists (
       select 1 from public.coupon_grants g where g.coupon_id = c.id and g.user_id = d.user_id
     )
  on conflict (coupon_id, user_id) where revoked_at is null do nothing;

  get diagnostics v_granted = row_count;

  return v_granted;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fn_delete_account(p_user_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_has_retained_records boolean;
  v_designation public.premium_designations;
begin
  if p_user_id is null then
    raise exception 'user_id_required' using errcode = '22004';
  end if;

  -- 지정, 해제, 탈퇴는 회원 행을 먼저 잠근다.
  perform 1 from public.profiles p where p.id = p_user_id for update;

  -- 프리미엄. 익명화로 끝나면 외래키 cascade 가 돌지 않아 여기서 닫고 지운다.
  delete from public.premium_notifications n where n.recipient_id = p_user_id or n.student_id = p_user_id;
  -- 저장소 파일은 앱이 지운다.
  delete from public.premium_materials m where m.student_id = p_user_id;
  delete from public.premium_rounds r where r.student_id = p_user_id;
  delete from public.premium_entry_sessions s where s.student_id = p_user_id;
  select * into v_designation from public.premium_designations d
   where d.student_id = p_user_id and d.released_at is null for update;
  if found then
    update public.premium_designations d set released_at = now(), version = d.version + 1
     where d.id = v_designation.id returning * into v_designation;
    insert into public.admin_access_logs (actor_kind, actor_login_id, action, resource_key, tenant_id, target_id, meta)
    values ('hq', 'system', 'premium_release', 'premiumDesignations', v_designation.tenant_id, p_user_id,
      jsonb_build_object('designation_id', v_designation.id, 'reason', 'account_delete', 'before', '{}'::jsonb,
        'after', jsonb_build_object('released_at', v_designation.released_at)));
  end if;
  update public.premium_designations d set phone = null, birth_date = null where d.student_id = p_user_id;

  select exists (
    select 1 from public.orders
     where user_id = p_user_id
        or parent_profile_id = p_user_id
        or student_profile_id = p_user_id
    union all
    select 1 from public.refund_requests
     where user_id = p_user_id
        or parent_profile_id = p_user_id
        or student_profile_id = p_user_id
        or requested_by = p_user_id
    union all
    select 1 from public.coupon_redemptions where user_id = p_user_id
  ) into v_has_retained_records;

  -- AI 호출 계기판. 운영 통계는 보존하고 개인 식별만 끊는다.
  update public.ai_model_calls set profile_id = null where profile_id = p_user_id;
  update public.ai_retrieval_events set profile_id = null where profile_id = p_user_id;

  -- 자기평가서(FK 역순). selfeval_sessions.ledger_id 가 원장을 참조하고 selfeval_session_activities 가
  -- activity_records 를 restrict 로 참조하므로 둘보다 앞에서 지운다. 20261006111050 의 블록을
  -- 이 파일이 함수 본문을 다시 쓰면서 그대로 가져온다.
  delete from public.selfeval_manual_logs
   where session_id in (select id from public.selfeval_sessions where profile_id = p_user_id);
  delete from public.selfeval_record_links
   where session_id in (select id from public.selfeval_sessions where profile_id = p_user_id);
  delete from public.selfeval_report_views
   where session_id in (select id from public.selfeval_sessions where profile_id = p_user_id);
  delete from public.selfeval_reports where profile_id = p_user_id;
  delete from public.selfeval_session_activities where profile_id = p_user_id;
  delete from public.selfeval_sessions where profile_id = p_user_id;

  -- 심화탐구(FK 역순). inquiry_sessions.ledger_id 가 원장을 참조하므로 원장 삭제보다 먼저.
  -- inquiry_assets 가 activity_records 를 참조하므로 활동 기록 삭제보다도 앞이다.
  delete from public.inquiry_reports where profile_id = p_user_id;
  delete from public.inquiry_submissions where profile_id = p_user_id;
  delete from public.inquiry_topics where profile_id = p_user_id;
  delete from public.inquiry_assets where profile_id = p_user_id;
  delete from public.inquiry_sessions where profile_id = p_user_id;

  -- 성장설계(FK 역순). growth_reports.ledger_id 가 원장을 참조하므로 원장 삭제보다 먼저.
  delete from public.growth_plan_items where profile_id = p_user_id;
  delete from public.growth_uploads where profile_id = p_user_id;
  delete from public.growth_reports where profile_id = p_user_id;
  delete from public.growth_profiles where profile_id = p_user_id;
  delete from public.activity_records where profile_id = p_user_id;
  delete from public.student_profiles where profile_id = p_user_id;
  delete from public.goal_students where profile_id = p_user_id;
  delete from public.performance_sessions where profile_id = p_user_id;
  delete from public.diagnosis_attempts where profile_id = p_user_id;
  delete from public.performance_credit_ledger where profile_id = p_user_id;
  delete from public.performance_session_vectors where profile_id = p_user_id;
  delete from public.program_access_grants where profile_id = p_user_id;
  delete from public.program_access where id = p_user_id;
  delete from public.payments where id = p_user_id;
  delete from public.identity_verifications where user_id = p_user_id;
  delete from public.mentor_applications where user_id = p_user_id;
  delete from public.phone_verifications where user_id = p_user_id;
  delete from public.student_link_codes where student_id = p_user_id;
  delete from public.parent_child_links where parent_id = p_user_id or student_id = p_user_id;
  delete from public.coupon_grants where user_id = p_user_id;
  delete from public.link_code_lookups where actor_id = p_user_id;
  delete from public.user_term_agreements where user_id = p_user_id;
  update public.enrollments set profile_id = null where profile_id = p_user_id;

  if v_has_retained_records then
    update public.profiles
       set name = null,
           phone = null,
           email = null,
           username = null,
           school_type = null,
           school_name = null,
           birth_date = null,
           gender = null,
           landline = null,
           address = null,
           address_detail = null,
           guardian_phone = null,
           memo = null,
           region = null,
           payment_terminal_id = null,
           marketing_agreed = false,
           ads_agreed = false,
           sms_agreed = false,
           guardian_consent = false,
           is_active = false,
           updated_at = now()
     where id = p_user_id;
    return 'anonymized';
  end if;

  delete from public.profiles where id = p_user_id;
  return 'deleted';
end;
$function$;

-- 계약 만료 익명화. 지정 기록이 없으면 결과가 지금과 같다.
CREATE OR REPLACE FUNCTION "public"."fn_anonymize_expired_b2b_members"("p_tenant" "uuid" DEFAULT NULL::"uuid", "p_actor_profile" "uuid" DEFAULT NULL::"uuid", "p_actor_email" "text" DEFAULT NULL::"text", "p_targets" "uuid"[] DEFAULT NULL::"uuid"[]) RETURNS TABLE("tenants_processed" bigint, "members_anonymized" bigint, "members_protected" bigint, "grace_end" "date", "not_yet" boolean, "members_skipped" bigint, "not_processed" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  c_name constant text := '삭제된 학생';
  v_default_days integer;
  v_today date;
  v_tenant record;
  v_ids uuid[];
  v_protected bigint;
  v_tenants bigint := 0;
  v_members bigint := 0;
  v_excluded bigint := 0;
  v_skipped_total bigint := 0;
  v_skipped bigint;
  v_not_processed bigint;
  v_not_processed_total bigint := 0;
  v_grace date;
  v_not_yet boolean := false;
begin
  if p_tenant is null or p_targets is null then
    raise exception 'tenant_and_targets_required' using errcode = 'WC101';
  end if;

  select case when jsonb_typeof(a.value) = 'number' then (a.value #>> '{}')::integer end
    into v_default_days
    from public.app_settings a where a.key = 'contract_grace_days';

  for v_tenant in
    select t.id, t.contract_end_date,
           coalesce(t.grace_ends_on, t.contract_end_date + v_default_days) as grace_end
      from public.tenants t
     where t.id = p_tenant
       and t.contract_end_date is not null
       and public.fn_local_date(now(), t.time_zone) > coalesce(t.grace_ends_on, t.contract_end_date + v_default_days)
     order by t.id
  loop
    with cand as (
      select p.id,
             exists (
               select 1 from public.program_access_grants g
                where g.profile_id = p.id and g.paid_amount > 0
                  and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
             ) as protected
        from public.profiles p
       where p.tenant_id = v_tenant.id and p.member_type = 'student' and p.name is distinct from c_name
       order by p.id
         for update of p skip locked
    ), done as (
      update public.profiles p
         set name = c_name, phone = null, email = null, username = null, birth_date = null, gender = null,
             landline = null, address = null, address_detail = null, memo = null, guardian_phone = null,
             payment_terminal_id = null, is_active = false
       where p.id in (select c.id from cand c where not c.protected and c.id = any (p_targets))
      returning p.id
    ), ban as (
      update auth.users u set banned_until = now() + interval '100 years'
       where u.id in (select d.id from done d)
    )
    select coalesce((select array_agg(d.id order by d.id) from done d), '{}'),
           (select count(*) from cand c where c.protected),
           (select count(*) from cand c where not c.protected and c.id <> all (p_targets)),
           (select count(*) from public.profiles p
             where p.id = any (p_targets) and p.tenant_id = v_tenant.id and p.member_type = 'student'
               and p.name is distinct from c_name and p.id not in (select c.id from cand c))
      into v_ids, v_protected, v_skipped, v_not_processed;

    -- 프리미엄 지정 기록의 휴대폰, 생년월일과 알림도 개인 식별 값이라 함께 지운다.
    -- version 을 올려 익명화 전에 연 화면의 저장이 지운 값을 되살리지 못하게 한다.
    update public.premium_designations d set phone = null, birth_date = null, version = d.version + 1
     where d.student_id = any (v_ids);
    delete from public.premium_notifications n where n.recipient_id = any (v_ids) or n.student_id = any (v_ids);

    v_skipped_total := v_skipped_total + v_skipped;
    v_not_processed_total := v_not_processed_total + v_not_processed;

    -- 유예가 지난 기관이면 지운 학생이 0명이어도 실행 기록을 남긴다.
    insert into public.admin_access_logs (profile_id, actor_email, actor_login_id, actor_kind, action, resource_key, tenant_id, row_count, meta)
    values (p_actor_profile, p_actor_email,
      case when p_actor_profile is null then 'system:b2b-retention-purge' end,
      'hq', 'member_purge', 'tenants', v_tenant.id, cardinality(v_ids),
      jsonb_build_object(
        'contract_end_date', v_tenant.contract_end_date,
        'grace_ends_on', v_tenant.grace_end,
        'deleted_count', cardinality(v_ids),
        'excluded_count', v_protected,
        'skipped_count', v_skipped,
        'not_processed', v_not_processed,
        'member_ids', to_jsonb(v_ids)));
    v_tenants := v_tenants + 1;
    v_members := v_members + cardinality(v_ids);
    v_excluded := v_excluded + v_protected;
  end loop;

  if p_tenant is not null then
    select coalesce(t.grace_ends_on, t.contract_end_date + v_default_days),
           public.fn_local_date(now(), t.time_zone)
      into v_grace, v_today from public.tenants t where t.id = p_tenant and t.contract_end_date is not null;
    v_not_yet := v_grace is null or v_today <= v_grace;
  end if;

  return query select v_tenants, v_members, v_excluded, v_grace, v_not_yet, v_skipped_total, v_not_processed_total;
end;
$$;

-- 학부모는 서버를 거쳐서만 읽는다.
alter policy "activity_records select own linked admin" on public.activity_records
  using ((profile_id = auth.uid()) or public.is_winning_admin());
alter policy "diagnosis_reports select own linked admin" on public.diagnosis_reports
  using ((profile_id = auth.uid()) or public.is_winning_admin());
alter policy "growth_plan_items select own linked admin" on public.growth_plan_items
  using ((profile_id = auth.uid()) or public.is_winning_admin());
alter policy "student_profiles select own linked admin" on public.student_profiles
  using ((profile_id = auth.uid()) or public.is_winning_admin());
