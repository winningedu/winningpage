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
     where a.kind = 'homeroom' and e.class_id = any (a.class_ids)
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
  v_designation public.premium_designations;
  v_name text;
  v_round public.premium_rounds;
  v_old public.premium_materials;
  v_id uuid;
  v_parent uuid;
  v_recipient uuid;
  v_note uuid;
  v_notes uuid[] := '{}';
begin
  if p_kind is null or p_kind not in ('안내문', '정기', '옵션') or nullif(btrim(coalesce(p_item, '')), '') is null
     or (p_kind = '안내문') <> (p_round is null) then
    raise exception 'premium_invalid_input' using errcode = 'WC190';
  end if;

  v_consultant := public.fn_premium_is_assigned(p_actor, p_student);
  if not v_consultant
     and not exists (select 1 from public.admin_members m where m.profile_id = p_actor and m.status = 'active') then
    raise exception 'premium_forbidden' using errcode = '42501';
  end if;

  -- 탈퇴와 겹치면 기다린다. 탈퇴가 지운 뒤에 자료가 다시 생기지 않는다.
  select p.name into v_name from public.profiles p where p.id = p_student and p.is_active is not false for key share;
  if not found then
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
