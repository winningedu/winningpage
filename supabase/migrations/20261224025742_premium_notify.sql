-- 프리미엄 알림 행과, 담당이 바뀌는 길 (U2).

-- 사건 키로 새로 들어간 행의 id 만 돌려준다. 발송은 그 행을 받은 쪽만 한다(U8).
-- 종료나 해제 뒤의 알림은 마지막 지정을 적는다(보관 3년의 기준).
create function public.fn_premium_notify(
  p_notification_id text, p_event text, p_student uuid, p_recipient uuid, p_content text
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_active bigint;
  v_id uuid;
begin
  -- 탈퇴와 겹치면 커밋 전의 값으로는 활성으로 보인다. 회원 행을 잠가 탈퇴가 끝나기를 기다린 뒤에 본다.
  -- 같은 학생이 받는 사람이면 한 행이다.
  perform 1 from public.profiles p where p.id in (p_student, p_recipient) order by p.id for key share;
  select count(*) into v_active from public.profiles p
   where p.id in (p_student, p_recipient) and p.is_active is not false;
  if v_active < (case when p_student = p_recipient then 1 else 2 end) then
    return null;
  end if;

  insert into public.premium_notifications (recipient_id, student_id, designation_id, notification_id, content, event_key)
  select p_recipient, p_student, d.id, p_notification_id, p_content,
         p_notification_id || ':' || p_recipient || ':' || p_event
    from public.premium_designations d
   where d.student_id = p_student
   order by (d.released_at is null) desc, d.released_at desc
   limit 1
  on conflict (event_key) do nothing
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.fn_premium_notify(text, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_premium_notify(text, text, uuid, uuid, text) to service_role;

CREATE OR REPLACE FUNCTION public.fn_premium_designate(p_actor uuid, p_ip text, p_student uuid, p_tenant uuid, p_class uuid, p_grade text, p_start date, p_end date, p_time_zone text, p_phone text, p_birth_date date, p_contract_parent uuid, p_under14_consent boolean, p_parent_share_consent boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_student public.profiles;
  v_tenant public.tenants;
  v_class_name text;
  v_group_name text;
  v_prev_class uuid;
  v_prev_number smallint;
  v_prev_tenant uuid;
  v_grade text;
  v_enrollment uuid;
  v_new public.premium_designations;
begin
  if p_start is null or p_end is null or p_end < p_start
     or nullif(btrim(coalesce(p_phone, '')), '') is null
     or not coalesce(public.fn_is_valid_time_zone(p_time_zone), false)
     or p_under14_consent is null or p_parent_share_consent is null then
    raise exception 'premium_invalid_input' using errcode = 'WC190';
  end if;

  -- 지정, 해제, 탈퇴는 회원 행을 먼저 잠근다. 같은 학생의 동시 지정은 여기서 줄을 선다.
  select * into v_student from public.profiles p where p.id = p_student for update;
  if not found or v_student.member_type is distinct from 'student' then
    raise exception 'not a student account' using errcode = 'WC094';
  end if;
  if v_student.is_active is false then
    raise exception 'premium_inactive_account' using errcode = 'WC190';
  end if;
  if exists (select 1 from public.premium_designations d where d.student_id = p_student and d.released_at is null) then
    raise exception 'premium_already_designated' using errcode = 'WC192';
  end if;

  if p_grade is null or p_grade not in ('중1', '중2', '중3', '고1', '고2', '고3', '졸업', 'N수', '해당 없음') then
    raise exception 'premium_grade_not_allowed' using errcode = 'WC193';
  end if;
  -- 졸업, N수, 해당 없음은 학적 표가 받지 않아 학적의 학년을 비운다.
  v_grade := case when p_grade in ('중1', '중2', '중3', '고1', '고2', '고3') then p_grade end;

  if p_contract_parent is not null and not exists (
    select 1 from public.parent_child_links l
     where l.parent_id = p_contract_parent and l.student_id = p_student and l.status = 'approved'
  ) then
    raise exception 'premium_parent_not_linked' using errcode = 'WC190';
  end if;

  select * into v_tenant from public.tenants t where t.id = p_tenant for share;
  if not found or v_tenant.product_kind <> '프리미엄' then
    raise exception 'premium_tenant_invalid' using errcode = 'WC191';
  end if;

  select c.name, g.name into v_class_name, v_group_name
    from public.classes c
    left join public.class_groups g on g.id = c.group_id
   where c.id = p_class and c.tenant_id = p_tenant and c.school_year = v_tenant.school_year
     and (c.group_id is null or g.deleted_at is null)
     and (c.grade is null or c.grade = v_grade)
     and exists (
       select 1 from public.teacher_class_assignments a
         join public.teachers te on te.id = a.teacher_id
        where a.class_id = c.id and te.status = 'active' and te.deleted_at is null
     );
  if not found then
    raise exception 'premium_class_invalid' using errcode = 'WC191';
  end if;

  if v_student.tenant_id = p_tenant then
    -- 되돌리기가 거절돼 프리미엄 기관에 남은 학생의 재지정. 직전 값은 닫힌 지난 기록의 것을 잇는다.
    select d.prev_tenant_id, d.prev_class_id, d.prev_number into v_prev_tenant, v_prev_class, v_prev_number
      from public.premium_designations d
     where d.student_id = p_student
     order by d.released_at desc
     limit 1;
  else
    v_prev_tenant := v_student.tenant_id;
    select e.class_id, e.number into v_prev_class, v_prev_number
      from public.student_enrollments e
      join public.tenants t on t.id = e.tenant_id and t.school_year = e.school_year
     where e.student_id = p_student and e.tenant_id = v_student.tenant_id and e.status = 'active';
  end if;

  -- 해제는 회원 정보의 학년으로 되돌린다. 가입만 한 학생은 행이 없고 학적 함수는 고치기만 하므로 여기서 만든다.
  -- 회원 행을 위에서 잠갔다.
  if p_grade <> '해당 없음' then
    insert into public.student_profiles (profile_id, grade) values (p_student, p_grade)
      on conflict (profile_id) do update set grade = excluded.grade, updated_at = now();
  end if;

  -- 기록을 먼저 넣어야 소속 잠금 트리거가 프리미엄 기관으로의 이동을 통과시킨다.
  insert into public.premium_designations (
    student_id, tenant_id, start_date, end_date, time_zone, phone, birth_date, contract_parent_id,
    under14_consent, parent_share_consent, prev_tenant_id, prev_class_id, prev_number
  ) values (
    p_student, p_tenant, p_start, p_end, p_time_zone, btrim(p_phone), p_birth_date, p_contract_parent,
    p_under14_consent, p_parent_share_consent, v_prev_tenant, v_prev_class, v_prev_number
  ) returning * into v_new;

  if v_student.tenant_id = p_tenant then
    select j.enrollment_id into v_enrollment
      from public.fn_enrollment_join(p_student, p_tenant, v_grade, v_group_name, v_class_name, null) j;
    update public.student_enrollments e set needs_confirm = false where e.id = v_enrollment and e.needs_confirm;
  else
    select m.enrollment_id into v_enrollment
      from public.fn_admin_move_student_tenant(p_actor, p_student, p_tenant, v_grade, v_group_name, v_class_name, null) m;
  end if;

  -- 이름이 맞지 않으면 학적 함수가 담당 없는 반을 새로 만든다. 고른 반이 아니면 전체를 되돌린다.
  if (select e.class_id from public.student_enrollments e where e.id = v_enrollment) is distinct from p_class then
    raise exception 'premium_class_invalid' using errcode = 'WC191';
  end if;

  -- 이동 함수가 지운 원래 학교 이름을 되돌린다(수행평가와 문의가 읽는다).
  update public.profiles p set school_name = v_student.school_name where p.id = p_student;

  perform public.fn_premium_audit(p_actor, p_ip, 'premium_designate', v_new, '{}'::jsonb, jsonb_build_object(
    'start_date', p_start, 'end_date', p_end, 'time_zone', p_time_zone, 'contract_parent_id', p_contract_parent,
    'under14_consent', p_under14_consent, 'parent_share_consent', p_parent_share_consent));

  perform public.fn_premium_notify('N-01', v_new.id::text, p_student, p_student, format('%s 학생이 위닝에듀 프리미엄 회원으로 지정되었습니다.', v_student.name));
  if p_contract_parent is not null then
    perform public.fn_premium_notify('N-01', v_new.id::text, p_student, p_contract_parent, format('%s 학생이 위닝에듀 프리미엄 회원으로 지정되었습니다.', v_student.name));
  end if;

  return v_new.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fn_enrollment_update(p_student uuid, p_expected_version integer, p_to_grade text, p_to_class_id uuid, p_to_number smallint, p_kind text, p_reason text, p_apply_year integer, p_actor uuid, p_tenant uuid, p_allowed_class_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(enrollment_id uuid, version integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_old public.student_enrollments;
  v_new public.student_enrollments;
  v_current_year integer;
  v_year integer;
  v_cur public.student_enrollments;
  v_teacher uuid;
  v_proxy uuid;
  v_constraint text;
  v_change uuid;
  v_parent uuid;
  v_recipient uuid;
begin
  if p_kind is null or p_kind not in ('homeroom_edit', 'admin_direct', 'pool_assign') then
    raise exception 'invalid enrollment update kind' using errcode = 'invalid_parameter_value';
  end if;

  -- 담임은 학급을 담당 학급 안으로만 옮긴다(다른 교사의 학급으로 보내는 길을 막는다).
  if p_allowed_class_ids is not null and p_to_class_id is not null
     and p_to_class_id <> all (p_allowed_class_ids) then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;

  -- 기관 행을 공유 잠금으로 읽어 학년도 넘기기와 겹치지 않게 한다.
  select t.school_year into v_current_year from public.tenants t where t.id = p_tenant for share;
  if v_current_year is null then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;
  v_year := coalesce(p_apply_year, v_current_year);
  if v_year not in (v_current_year, v_current_year + 1) then
    raise exception 'apply year must be the current or the next school year' using errcode = 'invalid_parameter_value';
  end if;

  select e.* into v_old
    from public.student_enrollments e
   where e.student_id = p_student and e.tenant_id = p_tenant and e.school_year = v_year
     for update;
  if not found then
    -- 다음 해 행이 없으면 만든다. 올해 학적이 있고(담임이면 담당 학급) 같은 기관의 학생만.
    if v_year = v_current_year + 1 then
      select e.* into v_cur from public.student_enrollments e
       where e.student_id = p_student and e.tenant_id = p_tenant and e.school_year = v_current_year
         for update;
      if found
         and (p_allowed_class_ids is null
              or (v_cur.class_id is not null and v_cur.class_id = any (p_allowed_class_ids))) then
        begin
          insert into public.student_enrollments (tenant_id, student_id, school_year, grade, class_id, number, updated_by)
          values (p_tenant, p_student, v_year, p_to_grade, p_to_class_id, p_to_number, p_actor)
          returning * into v_new;
        exception when unique_violation then
          get stacked diagnostics v_constraint = constraint_name;
          if v_constraint = 'student_enrollments_class_number_idx' then
            perform public.fn_raise_number_taken(p_to_class_id, p_to_number);
          end if;
          raise exception 'enrollment was changed by someone else' using errcode = 'WC078';
        end;
        select a.teacher_id, a.proxy_session_id into v_teacher, v_proxy from public.fn_console_actor(p_actor) a;
        insert into public.enrollment_changes (
          tenant_id, student_id, school_year, kind, status,
          to_grade, to_class_id, to_number,
          reason, requested_by, decided_by, decided_teacher_id, proxy_session_id, decided_at
        ) values (
          p_tenant, p_student, v_year, p_kind, 'applied',
          v_new.grade, v_new.class_id, v_new.number,
          p_reason, p_actor, p_actor, v_teacher, v_proxy, now()
        );
        return query select v_new.id, v_new.version;
        return;
      end if;
    end if;
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;
  if p_allowed_class_ids is not null
     and (case
            when v_old.class_id is null then
              not (p_kind = 'pool_assign' and p_to_class_id is not null
                   and p_to_class_id = any (p_allowed_class_ids))
            else v_old.class_id <> all (p_allowed_class_ids)
          end) then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;
  if v_old.version <> p_expected_version then
    raise exception 'enrollment was changed by someone else' using errcode = 'WC078';
  end if;

  begin
    update public.student_enrollments e
       set grade = p_to_grade, class_id = p_to_class_id, number = p_to_number,
           version = e.version + 1, updated_at = now(), updated_by = p_actor
     where e.id = v_old.id
    returning * into v_new;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'student_enrollments_class_number_idx' then
      perform public.fn_raise_number_taken(p_to_class_id, p_to_number);
    end if;
    raise;
  end;

  if v_new.school_year = v_current_year and p_to_grade is not null then
    update public.student_profiles sp set grade = p_to_grade, updated_at = now()
     where sp.profile_id = p_student and sp.grade is distinct from p_to_grade;
  end if;

  select a.teacher_id, a.proxy_session_id into v_teacher, v_proxy from public.fn_console_actor(p_actor) a;

  insert into public.enrollment_changes (
    tenant_id, student_id, school_year, kind, status,
    from_grade, from_class_id, from_number, to_grade, to_class_id, to_number,
    reason, base_version, requested_by, decided_by, decided_teacher_id, proxy_session_id, decided_at
  ) values (
    v_old.tenant_id, p_student, v_old.school_year, p_kind, 'applied',
    v_old.grade, v_old.class_id, v_old.number, v_new.grade, v_new.class_id, v_new.number,
    p_reason, p_expected_version, p_actor, p_actor, v_teacher, v_proxy, now()
  )
  returning id into v_change;

  -- 담당 컨설턴트는 반으로 정해진다. 학부모는 판정 함수가 여는 계약 학부모에게만 알린다.
  if v_new.school_year = v_current_year and v_new.class_id is not null and v_new.class_id is distinct from v_old.class_id
     and exists (select 1 from public.tenants t where t.id = p_tenant and t.product_kind = '프리미엄') then
    select d.contract_parent_id into v_parent
      from public.premium_designations d
     where d.student_id = p_student and d.released_at is null
       and exists (select 1 from public.parent_child_links l
                    where l.parent_id = d.contract_parent_id and l.student_id = p_student and l.status = 'approved');
    foreach v_recipient in array array_remove(array[p_student, v_parent], null) loop
      perform public.fn_premium_notify('N-13', v_change::text, p_student, v_recipient, (select format('%s 학생의 담당 컨설턴트가 변경되었습니다.', p.name) from public.profiles p where p.id = p_student));
    end loop;
  end if;

  return query select v_new.id, v_new.version;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fn_request_enrollment_change(p_to_grade text, p_to_group_name text, p_to_class_name text, p_to_number smallint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_enr public.student_enrollments;
  v_year integer;
  v_grade text;
  v_group uuid;
  v_class uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles pr where pr.id = v_uid and pr.member_type = 'student') then
    raise exception 'not a student account' using errcode = 'WC094';
  end if;

  select e.* into v_enr
    from public.student_enrollments e
    join public.tenants t on t.id = e.tenant_id and t.school_year = e.school_year
   where e.student_id = v_uid and e.status = 'active';
  if not found then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;

  -- 반 신청은 담당 변경 알림 없이 담당을 바꾸는 길이다. 학생이 직접 부를 수 있어 여기서 막는다.
  if exists (select 1 from public.tenants t where t.id = v_enr.tenant_id and t.product_kind = '프리미엄') then
    raise exception 'premium_class_request_not_allowed' using errcode = 'WC198';
  end if;

  v_grade := coalesce(p_to_grade, v_enr.grade);

  if nullif(btrim(p_to_group_name), '') is not null then
    select g.id into v_group from public.class_groups g
     where g.tenant_id = v_enr.tenant_id and lower(g.name) = lower(btrim(p_to_group_name)) and g.deleted_at is null;
    if v_group is null then
      raise exception 'class group not registered' using errcode = 'WC080';
    end if;
  end if;

  if nullif(btrim(p_to_class_name), '') is not null then
    -- 학년 null 은 다학년 학급을 뜻하므로, 학생은 항상 실제 학년으로만 학급을 신청할 수 있다.
    if v_grade is null then
      raise exception 'grade required for a class' using errcode = 'not_null_violation';
    end if;
    v_class := public.fn_class_ensure(v_enr.tenant_id, v_enr.school_year, v_grade, v_group, p_to_class_name);
  elsif v_grade is not distinct from v_enr.grade
        or exists (select 1 from public.classes c where c.id = v_enr.class_id and c.grade is null) then
    -- 학급은 학년에 속하므로 학년이 바뀌면 비우지만, 다학년 학급은 학생의 학년이 바뀌어도 유지한다.
    v_class := v_enr.class_id;
  end if;

  begin
    insert into public.enrollment_changes (
      tenant_id, student_id, school_year, kind, status,
      from_grade, from_class_id, from_number, to_grade, to_class_id, to_number,
      base_version, requested_by
    ) values (
      v_enr.tenant_id, v_uid, v_enr.school_year, 'request', 'pending',
      v_enr.grade, v_enr.class_id, v_enr.number, v_grade, v_class, coalesce(p_to_number, v_enr.number),
      v_enr.version, v_uid
    )
    returning id into v_id;
  exception when unique_violation then
    raise exception 'a request is already pending' using errcode = 'WC082';
  end;

  return v_id;
end;
$function$;
