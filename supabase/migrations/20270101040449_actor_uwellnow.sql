-- 회원 계정이 없는 uwellnow 직원의 작업을 접근 기록에 남긴다. 함수 네 개의 행위자 칸만 바꾼다.
-- create or replace 는 소유자와 EXECUTE 권한을 유지한다.

-- 'uwellnow' 는 회원 계정이 없는 uwellnow 직원의 작업이라는 뜻이다(p_actor 와 p_ip 가 모두 null).
create or replace function public.fn_issue_account(
  p_actor uuid, p_ip text, p_profile_id uuid, p_login_id text, p_member_type text, p_name text, p_phone text,
  p_guardian_phone text, p_school_name text, p_birth_date date, p_time_zone text, p_temp_hash text, p_temp_expires_at timestamptz
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_digits text[] := array_remove(array[
    nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), ''),
    nullif(regexp_replace(coalesce(p_guardian_phone, ''), '[^0-9]', '', 'g'), '')
  ], null);
  v_written uuid;
  v_constraint text;
begin
  if p_member_type is null or p_member_type not in ('student', 'parent') then
    raise exception 'issued_account_member_type' using errcode = '22023';
  end if;

  -- 같은 이름의 동시 발급은 여기서 줄을 선다. 자녀 번호만 있는 학생은 유일 인덱스가 잡지 못한다.
  perform pg_advisory_xact_lock(hashtextextended('issued_account:' || btrim(p_name), 0));
  if exists (
    select 1 from public.profiles p
     where p.id <> p_profile_id and btrim(p.name) = btrim(p_name)
       and (regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g') = any (v_digits)
         or regexp_replace(coalesce(p.guardian_phone, ''), '[^0-9]', '', 'g') = any (v_digits))
  ) then
    raise exception 'issued_account_duplicate_member' using errcode = 'WC199';
  end if;

  -- PG 의 제약 오류는 detail 에 이름과 번호가 든 행을 싣는다. 제약 이름만 남겨 다시 던진다.
  begin
    -- dev 의 handle_new_user 가 먼저 만든 빈 행은 채운다. 회원 유형이 있는 행은 덮어쓰지 않는다.
    insert into public.profiles as p (id, name, role, username, phone, guardian_phone, member_type, school_name, birth_date, time_zone)
    values (p_profile_id, btrim(p_name), 'user', btrim(p_login_id), nullif(btrim(p_phone), ''), nullif(btrim(p_guardian_phone), ''),
      p_member_type, nullif(btrim(p_school_name), ''), p_birth_date, p_time_zone)
    on conflict (id) do update set name = excluded.name, username = excluded.username, email = null, phone = excluded.phone,
      guardian_phone = excluded.guardian_phone, member_type = excluded.member_type, school_name = excluded.school_name,
      birth_date = excluded.birth_date, time_zone = excluded.time_zone, updated_at = now()
      where p.member_type is null
    returning p.id into v_written;
  exception when unique_violation or check_violation then
    get stacked diagnostics v_constraint = constraint_name;
    raise exception '%', v_constraint using errcode = sqlstate;
  end;
  if v_written is null then
    raise exception 'issued_account_profile_in_use' using errcode = '23505';
  end if;

  insert into public.issued_accounts (profile_id, temp_password_hash, temp_expires_at)
  values (p_profile_id, p_temp_hash, p_temp_expires_at);

  insert into public.admin_access_logs (profile_id, actor_email, actor_login_id, actor_kind, action, resource_key, target_id, meta)
  values (p_actor, coalesce((select a.email from public.profiles a where a.id = p_actor), p_actor::text),
    case when p_actor is null and p_ip is null then 'uwellnow' end,
    'hq', 'account_issue', 'issuedAccounts', p_profile_id, jsonb_build_object('ip', p_ip));
end;
$$;

-- 'uwellnow' 는 회원 계정이 없는 uwellnow 직원의 작업이라는 뜻이다(p_actor 와 p_ip 가 모두 null).
create or replace function public.fn_issued_account_reissue(
  p_actor uuid, p_ip text, p_login_id text, p_temp_hash text, p_temp_expires_at timestamptz
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_profile uuid;
begin
  -- 발급 행을 잠가 claim, restore 와 줄을 선다.
  select i.profile_id into v_profile
    from public.issued_accounts i
    join public.profiles p on p.id = i.profile_id
   where lower(btrim(p.username)) = lower(btrim(p_login_id))
     for update of i;
  if not found then
    raise exception 'issued_account_not_found' using errcode = 'P0002';
  end if;

  update public.issued_accounts i set temp_password_hash = p_temp_hash, temp_expires_at = p_temp_expires_at
   where i.profile_id = v_profile;
  delete from public.kakao_links k where k.user_id = v_profile;

  insert into public.admin_access_logs (profile_id, actor_email, actor_login_id, actor_kind, action, resource_key, target_id, meta)
  values (p_actor, coalesce((select a.email from public.profiles a where a.id = p_actor), p_actor::text),
    case when p_actor is null and p_ip is null then 'uwellnow' end,
    'hq', 'account_reissue', 'issuedAccounts', v_profile, jsonb_build_object('ip', p_ip));
  return v_profile;
end;
$$;

-- 'uwellnow' 는 회원 계정이 없는 uwellnow 직원의 작업이라는 뜻이다(p_actor 와 p_ip 가 모두 null).
create or replace function public.fn_premium_audit(p_actor uuid, p_ip text, p_action text, p_designation public.premium_designations, p_before jsonb, p_after jsonb) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.admin_access_logs (profile_id, actor_email, actor_login_id, actor_kind, action, resource_key, tenant_id, target_id, meta)
  values (
    p_actor,
    coalesce((select p.email from public.profiles p where p.id = p_actor), p_actor::text),
    case when p_actor is null and p_ip is null then 'uwellnow' end,
    'hq', p_action, 'premiumDesignations', (p_designation).tenant_id, (p_designation).student_id,
    jsonb_build_object('designation_id', (p_designation).id, 'ip', p_ip, 'before', p_before, 'after', p_after)
  )
$$;

-- 'uwellnow' 는 회원 계정이 없는 uwellnow 직원의 작업이라는 뜻이다. 데이터 SQL 이 set local app.actor_login_id 로 알린다.
CREATE OR REPLACE FUNCTION "public"."fn_log_settings_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_row jsonb;
  v_cols text[];
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_col text;
  v_tenant uuid;
  v_target uuid;
  v_meta jsonb;
begin
  v_row := coalesce(v_new, v_old);
  v_cols := case tg_table_name
    when 'tenant_service_settings' then array['enabled', 'starts_on', 'ends_on', 'monthly_limit', 'term_limit']
    when 'student_usage_overrides' then array['monthly_limit', 'term_limit']
    else array['contract_start_date', 'contract_end_date', 'term_months', 'grace_ends_on', 'mou_status',
                'trial_start_date', 'trial_end_date']
  end;

  foreach v_col in array v_cols loop
    if (v_old ->> v_col) is distinct from (v_new ->> v_col) then
      v_before := v_before || jsonb_build_object(v_col, v_old -> v_col);
      v_after := v_after || jsonb_build_object(v_col, v_new -> v_col);
    end if;
  end loop;
  if v_before = '{}'::jsonb and v_after = '{}'::jsonb then
    return coalesce(new, old);
  end if;

  if tg_table_name = 'student_usage_overrides' then
    v_target := (v_row ->> 'profile_id')::uuid;
    select p.tenant_id into v_tenant from public.profiles p where p.id = v_target;
    v_meta := jsonb_build_object('program_key', v_row ->> 'program_key');
  elsif tg_table_name = 'tenant_service_settings' then
    v_target := (v_row ->> 'tenant_id')::uuid;
    v_tenant := v_target;
    v_meta := jsonb_build_object('program_key', v_row ->> 'program_key');
  else
    v_target := (v_row ->> 'id')::uuid;
    v_tenant := v_target;
    v_meta := '{}'::jsonb;
  end if;
  -- 기관이 지워지는 중(cascade)이면 외래키를 걸 수 없으니 기관 칸을 비운다.
  select t.id into v_tenant from public.tenants t where t.id = v_tenant;

  if v_uid is not null then
    select p.email into v_email from public.profiles p where p.id = v_uid;
    v_email := coalesce(v_email, v_uid::text);
  end if;

  insert into public.admin_access_logs (
    profile_id, actor_email, actor_login_id, actor_kind, action, resource_key, tenant_id, target_id, meta, created_at
  ) values (
    v_uid, v_email, case when v_uid is null then case when current_setting('app.actor_login_id', true) = 'uwellnow' then 'uwellnow' else 'system' end end, 'hq', 'settings_change', tg_table_name,
    v_tenant, v_target, v_meta || jsonb_build_object('before', v_before, 'after', v_after),
    clock_timestamp()
  );
  return coalesce(new, old);
end;
$$;
