-- 프리미엄 뒷정리: 팝업 공개 읽기, N-13 조건, 알림함 문구.

-- 역할을 정한 팝업은 브라우저 롤이 직접 읽지 않는다. 서버(site/popups)는 service role 로 읽고 역할을 거른다.
alter policy popups_public_read on public.popups
  using ((is_active = true and target_role is null) or public.is_admin());

-- N-13 은 담당 컨설턴트가 실제로 바뀔 때만 쓴다.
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
     and exists (select 1 from public.tenants t where t.id = p_tenant and t.product_kind = '프리미엄')
     -- 두 반의 담당 컨설턴트가 같으면 가족에게 바뀐 것이 없다. 담당은 fn_premium_is_assigned 와 같은 기준이다.
     and (v_old.class_id is null or exists (
       select 1
         from public.teachers te
         join public.profiles c on c.id = te.profile_id and c.is_active is not false
        cross join lateral public.fn_console_actor(te.profile_id) a
        where te.tenant_id = p_tenant and a.kind = 'homeroom'
          and (v_old.class_id = any (a.class_ids)) <> (v_new.class_id = any (a.class_ids))
     )) then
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
