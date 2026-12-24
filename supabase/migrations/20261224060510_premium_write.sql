-- 위닝프리미엄. 자료, 학생 계정 진입, 상담 요청을 쓰는 함수.

-- 정기와 옵션 자료는 회차에 매인다. 두 표는 아직 비어 있다.
alter table public.premium_rounds add constraint premium_rounds_status_check check (status in ('등록', '해제'));
-- on delete 를 두지 않는다. 회차만 지우는 것은 막고, 학생 삭제의 cascade 는 문장 끝에 검사돼 통과한다.
alter table public.premium_materials add column round_id uuid references public.premium_rounds(id);
alter table public.premium_materials add constraint premium_materials_round_check check ((kind = '안내문') = (round_id is null));
create index premium_materials_round_idx on public.premium_materials (round_id);

-- 담당 학생: 활성 컨설턴트(teachers.role = 'homeroom')의 반에 학생의 지금 학적이 있다.
create function public.fn_premium_is_assigned(p_consultant uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
      from public.fn_console_actor(p_consultant) a
      join public.profiles c on c.id = p_consultant and c.is_active is not false
      join public.profiles p on p.id = p_student
      join public.tenants t on t.id = p.tenant_id
      join public.student_enrollments e
        on e.student_id = p.id and e.tenant_id = t.id and e.school_year = t.school_year and e.status = 'active'
     -- 해제돼 학교 반으로 돌아간 학생은 담당이 아니다.
     where a.kind = 'homeroom' and t.product_kind = '프리미엄' and e.class_id = any (a.class_ids)
  )
$$;
revoke all on function public.fn_premium_is_assigned(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_premium_is_assigned(uuid, uuid) to service_role;

-- 컨설턴트가 한 일과 본사 관리자가 한 일을 남긴다. 대상은 학생이다.
create function public.fn_premium_actor_audit(
  p_actor uuid, p_as_teacher boolean, p_ip text, p_action text, p_student uuid, p_tenant uuid, p_meta jsonb
) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.admin_access_logs (
    profile_id, actor_email, actor_login_id, teacher_id, actor_kind, action, resource_key, tenant_id, target_id, meta
  )
  select p_actor,
         case when not p_as_teacher then coalesce(p.email, p_actor::text) end,
         te.login_id, te.id,
         case when p_as_teacher then 'teacher' else 'hq' end,
         p_action, 'premiumDesignations', p_tenant, p_student,
         p_meta || jsonb_build_object('ip', p_ip)
    from (select 1) one
    left join public.profiles p on p.id = p_actor
    left join lateral (
      select t.id, t.login_id from public.teachers t
       where p_as_teacher and t.profile_id = p_actor
       order by t.deleted_at desc nulls first
       limit 1
    ) te on true
$$;
revoke all on function public.fn_premium_actor_audit(uuid, boolean, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.fn_premium_actor_audit(uuid, boolean, text, text, uuid, uuid, jsonb) to service_role;

create function public.fn_premium_add_material(
  p_actor uuid, p_ip text, p_student uuid, p_kind text, p_round uuid, p_item text,
  p_file_name text, p_storage_path text, p_size_bytes bigint, p_format text
) returns table(material_id uuid, created boolean, notification_ids uuid[])
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_consultant boolean;
  v_active boolean;
  v_designation public.premium_designations;
  v_name text;
  v_round public.premium_rounds;
  v_old public.premium_materials;
  v_id uuid;
  v_parent uuid;
  v_recipient uuid;
  v_note uuid;
  v_notes uuid[] := '{}'::uuid[];
begin
  if p_kind is null or p_kind not in ('안내문', '정기', '옵션') or nullif(btrim(coalesce(p_item, '')), '') is null
     or (p_kind = '안내문') <> (p_round is null) then
    raise exception 'premium_invalid_input' using errcode = 'WC190';
  end if;

  -- 탈퇴, 해제와 겹치면 기다린 뒤의 상태로 권한을 본다. 탈퇴가 지운 뒤에 자료가 다시 생기지 않는다.
  select p.name into v_name from public.profiles p where p.id = p_student and p.is_active is not false for key share;
  v_active := found;

  -- 권한 확인이 계정 상태보다 먼저다. 권한 없는 사람에게 상태를 알려 주지 않는다.
  v_consultant := public.fn_premium_is_assigned(p_actor, p_student);
  if not v_consultant
     and not exists (select 1 from public.admin_members m where m.profile_id = p_actor and m.status = 'active') then
    raise exception 'premium_forbidden' using errcode = '42501';
  end if;
  if not v_active then
    raise exception 'premium_inactive_account' using errcode = 'WC190';
  end if;
  select * into v_designation from public.premium_designations d
   where d.student_id = p_student
   order by (d.released_at is null) desc, d.released_at desc
   limit 1;
  if not found then
    raise exception 'premium_not_designated' using errcode = 'WC190';
  end if;

  -- 회차 해제와 겹치면 기다린 뒤의 상태를 본다.
  select * into v_round from public.premium_rounds r where r.id = p_round and r.student_id = p_student for share;

  -- 다시 보낸 완료 요청은 그 사이에 회차가 해제됐어도 같은 자료를 돌려준다.
  select * into v_old from public.premium_materials m where m.storage_path = p_storage_path;
  if v_old.id is null then
    if p_round is not null and v_round.status is distinct from '등록' then
      raise exception 'premium_round_invalid' using errcode = 'WC190';
    end if;

    insert into public.premium_materials (kind, student_id, round_id, item, file_name, storage_path, size_bytes, format, uploaded_by)
    values (p_kind, p_student, p_round, p_item, p_file_name, p_storage_path, p_size_bytes, p_format, p_actor)
    on conflict (storage_path) do nothing
    returning id into v_id;
    if v_id is null then
      select * into v_old from public.premium_materials m where m.storage_path = p_storage_path;
    end if;
  end if;

  if v_id is null then
    if v_old.student_id is distinct from p_student then
      raise exception 'premium_material_path_taken' using errcode = 'WC190';
    end if;
    return query select v_old.id, false, v_notes;
    return;
  end if;

  if v_designation.parent_share_consent
     and public.fn_premium_parent_can_view(v_designation.contract_parent_id, p_student, now(), now()) then
    v_parent := v_designation.contract_parent_id;
  end if;
  for v_recipient in select x from unnest(array[p_student, v_parent]) x where x is not null order by x loop
    v_note := public.fn_premium_notify(
      case when p_kind = '안내문' then 'N-04' else 'N-06' end, v_id::text, p_student, v_recipient,
      format(case when p_kind = '안내문' then '%s 학생의 %s 안내문이 등록되었습니다.' else '%s 학생의 %s 자료가 등록되었습니다.' end,
             v_name, p_item));
    if v_note is not null then
      v_notes := v_notes || v_note;
    end if;
  end loop;

  perform public.fn_premium_actor_audit(
    p_actor, v_consultant, p_ip, 'premium_material_upload', p_student, v_designation.tenant_id,
    jsonb_build_object('material_id', v_id, 'before', null, 'after', jsonb_build_object(
      'kind', p_kind, 'round_id', p_round, 'item', p_item, 'format', p_format, 'size_bytes', p_size_bytes)));

  return query select v_id, true, v_notes;
end;
$$;
revoke all on function public.fn_premium_add_material(uuid, text, uuid, text, uuid, text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.fn_premium_add_material(uuid, text, uuid, text, uuid, text, text, text, bigint, text) to service_role;

-- 학생 계정 진입에서 컨설턴트와 학생 쪽 조건. 시작과 요청마다의 확인이 함께 쓴다.
create function public.fn_premium_entry_allowed(p_consultant uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.fn_premium_is_assigned(p_consultant, p_student)
     and public.fn_premium_in_period(p_student)
     and exists (select 1 from public.fn_console_actor(p_consultant) a where a.must_change_password is not true)
     and exists (
       select 1
         from public.profiles p
         join public.premium_designations d
           on d.student_id = p.id and d.released_at is null and d.tenant_id = p.tenant_id
        where p.id = p_student and p.is_active is not false
     )
$$;
revoke all on function public.fn_premium_entry_allowed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_premium_entry_allowed(uuid, uuid) to service_role;

-- 컨설턴트의 열린 세션을 닫고 남긴다. 만료가 지났으면 사유는 expired 다.
create function public.fn_premium_entry_close(p_consultant uuid, p_ip text, p_reason text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_session public.premium_entry_sessions;
begin
  update public.premium_entry_sessions
     set ended_at = least(now(), expires_at),
         end_reason = case when expires_at <= now() then 'expired' else p_reason end
   where consultant_id = p_consultant and ended_at is null
   returning * into v_session;
  if not found then
    return null;
  end if;

  perform public.fn_premium_actor_audit(
    p_consultant, true, p_ip, 'student_entry_end', v_session.student_id, v_session.tenant_id,
    jsonb_build_object('session_id', v_session.id, 'service', v_session.service,
      'before', jsonb_build_object('ended_at', null, 'end_reason', null),
      'after', jsonb_build_object('ended_at', v_session.ended_at, 'end_reason', v_session.end_reason)));
  return v_session.id;
end $$;
revoke all on function public.fn_premium_entry_close(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fn_premium_entry_close(uuid, text, text) to service_role;

create function public.fn_premium_entry_start(p_consultant uuid, p_ip text, p_student uuid, p_service text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_session public.premium_entry_sessions;
begin
  if p_service is null or p_service not in ('수행평가', '심화탐구', '자기평가') then
    raise exception 'premium_invalid_input' using errcode = 'WC190';
  end if;

  -- 컨설턴트 탈퇴와 교착하지 않게 세션보다 회원 행을 먼저 잠근다.
  perform 1 from public.profiles where id = p_consultant for key share;
  -- 같은 컨설턴트의 시작과 종료를 줄 세운다. 학생 잠금은 겹친 탈퇴가 지울 세션이 남지 않게 한다.
  perform pg_advisory_xact_lock(hashtextextended('premium_entry:' || p_consultant, 0));
  perform 1 from public.profiles where id = p_student for key share;

  if not public.fn_premium_entry_allowed(p_consultant, p_student) then
    raise exception 'premium_entry_not_allowed' using errcode = '42501';
  end if;

  perform public.fn_premium_entry_close(p_consultant, p_ip, 'replaced');

  insert into public.premium_entry_sessions (consultant_id, student_id, tenant_id, service, expires_at)
  select p_consultant, p.id, p.tenant_id, p_service, now() + interval '8 hours'
    from public.profiles p where p.id = p_student
  returning * into v_session;

  perform public.fn_premium_actor_audit(
    p_consultant, true, p_ip, 'student_entry_start', p_student, v_session.tenant_id,
    jsonb_build_object('session_id', v_session.id, 'service', p_service,
      'before', null, 'after', jsonb_build_object('expires_at', v_session.expires_at)));
  return v_session.id;
end $$;
revoke all on function public.fn_premium_entry_start(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_premium_entry_start(uuid, text, uuid, text) to service_role;

create function public.fn_premium_entry_end(p_consultant uuid, p_ip text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from public.profiles where id = p_consultant for key share;
  perform pg_advisory_xact_lock(hashtextextended('premium_entry:' || p_consultant, 0));
  return public.fn_premium_entry_close(p_consultant, p_ip, 'manual');
end $$;
revoke all on function public.fn_premium_entry_end(uuid, text) from public, anon, authenticated;
grant execute on function public.fn_premium_entry_end(uuid, text) to service_role;

-- 요청마다 부른다. 쓰지도 잠그지도 않는다. 조건이 하나라도 깨지면 행이 없다.
create function public.fn_premium_entry_student(p_session uuid, p_consultant uuid)
returns table(student_id uuid, service text)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.student_id, s.service
    from public.premium_entry_sessions s
   where s.id = p_session and s.consultant_id = p_consultant
     and s.ended_at is null and s.expires_at > now()
     and public.fn_premium_entry_allowed(s.consultant_id, s.student_id)
$$;
revoke all on function public.fn_premium_entry_student(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_premium_entry_student(uuid, uuid) to service_role;

-- 학생의 상담 요청. 요청 행과 N-07 이 한 트랜잭션이다.
create function public.fn_premium_request_consult(p_student uuid, p_service text, p_message text)
returns table(request_id bigint, notification_ids uuid[])
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text;
  v_phone text;
  v_request bigint;
  v_recipient uuid;
  v_notification uuid;
  v_ids uuid[] := '{}'::uuid[];
begin
  if nullif(btrim(p_service), '') is null then
    raise exception 'premium_invalid_input' using errcode = 'WC190';
  end if;

  -- 겹친 탈퇴가 먼저면 기다린 뒤 거절한다.
  select p.name into v_name from public.profiles p
   where p.id = p_student and p.is_active is not false for key share;
  if not found then
    raise exception 'premium_inactive_account' using errcode = 'WC190';
  end if;

  select d.phone into v_phone from public.premium_designations d
   where d.student_id = p_student
   order by (d.released_at is null) desc, d.released_at desc
   limit 1;
  if not found then
    raise exception 'premium_not_designated' using errcode = 'WC190';
  end if;
  if nullif(v_phone, '') is null then
    raise exception 'premium_phone_missing' using errcode = 'WC190';
  end if;

  insert into public.premium_consult_requests (student_id, name, phone, service, message)
  values (p_student, v_name, v_phone, p_service, coalesce(p_message, ''))
  returning id into v_request;

  -- 받는 사람 순서를 고정해 겹친 요청끼리 잠금이 엇갈리지 않게 한다.
  for v_recipient in
    select t.profile_id from public.teachers t
     where t.role = 'homeroom' and public.fn_premium_is_assigned(t.profile_id, p_student)
    union
    select m.profile_id from public.admin_members m
     where m.status = 'active' and exists (
       select 1 from public.fn_admin_effective_permissions(m.profile_id) e
        where e.resource_key = 'premiumDesignations' and e.level <> 'none'
     )
     order by 1
  loop
    v_notification := public.fn_premium_notify(
      'N-07', v_request::text, p_student, v_recipient, format('%s 학생이 상담을 요청했습니다.', v_name));
    if v_notification is not null then
      v_ids := v_ids || v_notification;
    end if;
  end loop;

  return query select v_request, v_ids;
end $$;
revoke all on function public.fn_premium_request_consult(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fn_premium_request_consult(uuid, text, text) to service_role;
