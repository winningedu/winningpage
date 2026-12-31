-- 발급 계정 (U1). 위닝이 명단으로 받아 가는 아이디와 임시 비밀번호의 표와 함수다. 서버(service_role)만 쓴다.
-- issued_accounts 가 0행이면 지금 동작과 같다. 임시 비밀번호 해시가 비어 있으면 새 비밀번호를 정한 상태다.
-- 오류 코드: WC199 이름과 번호가 같은 회원이 있음, 22023 회원 유형, 23505 와 23514 는 메시지가 제약 이름, P0002 발급 계정 없음.
-- 한 문장을 한 줄에 쓴다 (supabase/grants/functionGrants.test.ts 가 줄 단위로 읽는다).

create table public.issued_accounts (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  temp_password_hash text,
  temp_expires_at timestamptz not null
);
alter table public.issued_accounts enable row level security;
revoke all on table public.issued_accounts from public, anon, authenticated;
grant all on table public.issued_accounts to service_role;
create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.issued_accounts for each statement execute function public.fn_block_qa_admin_write();

create function public.fn_issue_account(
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

  insert into public.admin_access_logs (profile_id, actor_email, actor_kind, action, resource_key, target_id, meta)
  values (p_actor, coalesce((select a.email from public.profiles a where a.id = p_actor), p_actor::text),
    'hq', 'account_issue', 'issuedAccounts', p_profile_id, jsonb_build_object('ip', p_ip));
end;
$$;
revoke all on function public.fn_issue_account(uuid, text, uuid, text, text, text, text, text, text, date, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_issue_account(uuid, text, uuid, text, text, text, text, text, text, date, text, text, timestamptz) to service_role;

-- 조건부 UPDATE 한 번이라 동시에 불러도 하나만 true 다.
-- 행위자는 회원 본인이라 meta 에 self 를 적는다. actor_kind 가 비면 보관 기한 파기 대상에서 빠지므로 hq 로 두고 actor_login_id 에 본인 아이디를 적는다.
create function public.fn_first_password_claim(p_profile_id uuid, p_temp_hash text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.issued_accounts i set temp_password_hash = null
   where i.profile_id = p_profile_id and i.temp_password_hash = p_temp_hash and i.temp_expires_at > now();
  if not found then
    return false;
  end if;

  insert into public.admin_access_logs (profile_id, actor_login_id, actor_kind, action, resource_key, target_id, meta)
  select p.id, p.username, 'hq', 'password_set', 'issuedAccounts', p.id, '{"self": true}'::jsonb from public.profiles p where p.id = p_profile_id;
  return true;
end;
$$;
revoke all on function public.fn_first_password_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.fn_first_password_claim(uuid, text) to service_role;

-- 해시가 비어 있고 기한이 자리를 잡을 때와 같을 때만 되돌린다. 다시 발급하면 기한이 달라져 옛 해시가 살아나지 않는다.
create function public.fn_first_password_restore(p_profile_id uuid, p_temp_hash text, p_temp_expires_at timestamptz) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.issued_accounts i set temp_password_hash = p_temp_hash
   where i.profile_id = p_profile_id and i.temp_password_hash is null and i.temp_expires_at = p_temp_expires_at;
  if not found then
    return false;
  end if;

  insert into public.admin_access_logs (profile_id, actor_login_id, actor_kind, action, resource_key, target_id, meta)
  select p.id, p.username, 'hq', 'password_set', 'issuedAccounts', p.id, '{"undone": true, "self": true}'::jsonb from public.profiles p where p.id = p_profile_id;
  return true;
end;
$$;
revoke all on function public.fn_first_password_restore(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_first_password_restore(uuid, text, timestamptz) to service_role;

create function public.fn_issued_account_reissue(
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

  insert into public.admin_access_logs (profile_id, actor_email, actor_kind, action, resource_key, target_id, meta)
  values (p_actor, coalesce((select a.email from public.profiles a where a.id = p_actor), p_actor::text),
    'hq', 'account_reissue', 'issuedAccounts', v_profile, jsonb_build_object('ip', p_ip));
  return v_profile;
end;
$$;
revoke all on function public.fn_issued_account_reissue(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.fn_issued_account_reissue(uuid, text, text, text, timestamptz) to service_role;

-- 권한(service_role 만)은 create or replace 가 유지한다. 발급 계정은 회원이 이메일을 바꿔도 아이디로 로그인된다.
create or replace function public.fn_login_resolve_email(p_username text) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case when p.member_type = 'teacher' then lower(btrim(p.username)) || '@teacher.schoolmentor.kr' else u.email::text end
    from public.profiles p
    left join public.issued_accounts i on i.profile_id = p.id
    left join auth.users u on u.id = i.profile_id
   where (p.member_type = 'teacher' or i.profile_id is not null)
     and p.username is not null
     and btrim(p.username) <> ''
     and lower(btrim(p.username)) = lower(btrim(p_username))
$$;

-- 20261209102710 의 본문에 발급 아이디 잠금 하나를 더했다. 트리거(BEFORE UPDATE, 열 제한 없음)와 예외(service_role, 관리자)는 그대로다.
create or replace function public.fn_profiles_lock_identity_fields()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_verified_at timestamptz;
begin
  if auth.role() = 'authenticated' and not public.is_admin() then
    -- 발급 회원의 아이디는 다시 발급과 로그인이 계정을 찾는 값이다. 잘못 받은 사람이 바꾸면 다시 발급이 닿지 않는다.
    if new.username is distinct from old.username
       and exists (select 1 from public.issued_accounts i where i.profile_id = old.id) then
      raise exception using errcode = 'P0001',
        message = '발급받은 아이디는 변경할 수 없습니다.';
    end if;

    if old.name is not null and new.name is distinct from old.name then
      raise exception using errcode = 'P0001',
        message = '이름, 생년월일, 성별은 변경할 수 없습니다.';
    end if;

    if old.birth_date is not null and new.birth_date is distinct from old.birth_date then
      raise exception using errcode = 'P0001',
        message = '이름, 생년월일, 성별은 변경할 수 없습니다.';
    end if;

    if old.gender is not null and new.gender is distinct from old.gender then
      raise exception using errcode = 'P0001',
        message = '이름, 생년월일, 성별은 변경할 수 없습니다.';
    end if;

    if old.birth_date is null and new.birth_date is not null
       and coalesce(current_setting('app.member_type_set_via_rpc', true), '') <> 'on' then
      if new.member_type is distinct from 'student' then
        raise exception using errcode = 'WC160',
          message = 'birth_date_student_only';
      end if;

      if new.birth_date >= public.fn_local_date(now(), new.time_zone) then
        raise exception using errcode = 'WC159',
          message = 'birth_date_not_past';
      end if;

      select max(iv.verified_at) into v_verified_at
        from public.identity_verifications iv
       where iv.user_id = new.id
         and iv.purpose = 'under14_guardian'
         and iv.status = 'verified';

      if v_verified_at is not null
         and public.fn_age_14_reached(new.birth_date, public.fn_local_date(v_verified_at, new.time_zone)) then
        raise exception using errcode = 'WC161',
          message = 'birth_date_not_under14';
      end if;
    end if;
  end if;

  return new;
end;
$$;
