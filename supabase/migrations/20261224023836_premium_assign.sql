-- 위닝프리미엄 1차의 지정, 기간 수정, 해제와 소속 잠금 (U2).
-- 지정 기록이 0행이고 프리미엄 기관이 0곳이면 지금 동작과 같다.
-- 오류 코드: WC190 입력, WC191 기관과 반, WC192 이미 지정, WC193 학년, WC194 version 충돌,
-- WC195 바꿀 수 없는 수정, WC196 지정 중 소속 변경, WC197 지정 없이 프리미엄 기관.

alter table public.admin_access_logs drop constraint admin_access_logs_action_check;
alter table public.admin_access_logs add constraint admin_access_logs_action_check check (action in ('download', 'unmask', 'view', 'report_view', 'update', 'export', 'account_issue', 'account_reissue', 'account_status', 'account_delete', 'password_set', 'teacher_import', 'proxy_start', 'proxy_end', 'settings_change', 'member_purge', 'create', 'delete', 'premium_designate', 'premium_release', 'premium_end_date', 'premium_contract_parent', 'premium_consent', 'premium_material_upload', 'student_entry_start', 'student_entry_end'));

-- 지정과 해제 기록은 권한 부여와 말소 내역이라 3년 보관한다. 나머지 프리미엄 동작은 2년이다.
CREATE OR REPLACE FUNCTION "public"."fn_purge_b2b_retention"() RETURNS TABLE("enrollment_changes_deleted" bigint, "enrollments_deleted" bigint, "access_logs_deleted" bigint, "memos_deleted" bigint, "student_flags_deleted" bigint, "counsel_statuses_deleted" bigint, "login_days_deleted" bigint)
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_tenants uuid[];
  v_students uuid[];
  v_changes bigint;
  v_enrollments bigint;
  v_logs bigint;
  v_memos bigint;
  v_flags bigint;
  v_counsel bigint;
  v_login_days bigint;
begin
  delete from public.teacher_memos m
   using (
     select e.tenant_id, e.student_id
       from public.student_enrollments e
      where e.status = 'graduated'
      group by e.tenant_id, e.student_id
     having max(e.graduated_at) < now() - interval '1 year'
        and not exists (
          select 1 from public.student_enrollments a
           where a.tenant_id = e.tenant_id and a.student_id = e.student_id and a.status = 'active'
        )
   ) g
   where m.tenant_id = g.tenant_id and m.student_id = g.student_id;
  get diagnostics v_memos = row_count;

  select coalesce(array_agg(g.tenant_id), '{}'), coalesce(array_agg(g.student_id), '{}')
    into v_tenants, v_students
    from (
      select e.tenant_id, e.student_id
        from public.student_enrollments e
       where e.status = 'graduated'
       group by e.tenant_id, e.student_id
      having max(e.graduated_at) < now() - interval '2 years'
         and not exists (
           select 1 from public.student_enrollments a
            where a.tenant_id = e.tenant_id and a.student_id = e.student_id and a.status = 'active'
         )
    ) g;

  delete from public.student_flags f
   where (f.tenant_id, f.student_id) in (select * from unnest(v_tenants, v_students));
  get diagnostics v_flags = row_count;

  delete from public.counsel_statuses c
   where (c.tenant_id, c.student_id) in (select * from unnest(v_tenants, v_students));
  get diagnostics v_counsel = row_count;

  delete from public.enrollment_changes c
   where (c.tenant_id, c.student_id) in (select * from unnest(v_tenants, v_students));
  get diagnostics v_changes = row_count;

  delete from public.student_enrollments e
   where (e.tenant_id, e.student_id) in (select * from unnest(v_tenants, v_students));
  get diagnostics v_enrollments = row_count;

  -- 권한 부여, 변경, 말소 내역(관리자 권한, 교사와 학교 관리자 계정, 반 배정, 학년도 전환)은 3년 보관한다.
  delete from public.admin_access_logs l
   where l.actor_kind is not null
     and l.created_at < now() - case
       when (l.resource_key in ('adminRoles', 'adminMembers') and l.action <> 'view')
         or (l.resource_key = 'console.teachers' and l.action in
              ('account_issue', 'account_reissue', 'account_status', 'account_delete', 'teacher_import', 'update'))
         or (l.resource_key in ('console.teacher_assignments', 'schoolYear') and l.action = 'update')
         or (l.resource_key = 'premiumDesignations' and l.action in ('premium_designate', 'premium_release'))
         then interval '3 years'
       when l.action = 'member_purge' then interval '1 year'
       else interval '2 years'
     end;
  get diagnostics v_logs = row_count;

  -- 로그인 기록은 순간(slot_start) 기준이라 시간대가 없다.
  delete from public.profile_login_slots s
   where s.slot_start < now() - interval '2 years';
  get diagnostics v_login_days = row_count;

  return query select v_changes, v_enrollments, v_logs, v_memos, v_flags, v_counsel, v_login_days;
end;
$$;

-- 지정 기록의 감사 로그. 휴대폰과 생년월일 값은 적지 않는다(3년 남는다).
create function public.fn_premium_audit(p_actor uuid, p_ip text, p_action text, p_designation public.premium_designations, p_before jsonb, p_after jsonb) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.admin_access_logs (profile_id, actor_email, actor_kind, action, resource_key, tenant_id, target_id, meta)
  values (
    p_actor,
    coalesce((select p.email from public.profiles p where p.id = p_actor), p_actor::text),
    'hq', p_action, 'premiumDesignations', (p_designation).tenant_id, (p_designation).student_id,
    jsonb_build_object('designation_id', (p_designation).id, 'ip', p_ip, 'before', p_before, 'after', p_after)
  )
$$;
revoke all on function public.fn_premium_audit(uuid, text, text, public.premium_designations, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fn_premium_audit(uuid, text, text, public.premium_designations, jsonb, jsonb) to service_role;

-- "반이 있으면 학년이 있다"는 규칙을 제약에서 트리거로 옮긴다. CHECK 는 다른 표를 볼 수 없어 프리미엄 다학년 반 예외를 못 둔다.
-- 함수를 먼저 바꾸고 제약을 지워 규칙이 비는 순간이 없게 한다. roster_pending_students 에서 부를 때는 그대로다.
create or replace function public.fn_class_grade_match() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_grade text;
  v_kind text;
begin
  if new.class_id is not null then
    select c.grade, t.product_kind into v_grade, v_kind
      from public.classes c
      join public.tenants t on t.id = c.tenant_id
     where c.id = new.class_id;
    if tg_table_name = 'student_enrollments' and new.grade is null and (v_grade is not null or v_kind is distinct from '프리미엄') then
      raise exception 'class needs a grade' using errcode = 'check_violation';
    end if;
    if v_grade is not null and v_grade is distinct from new.grade then
      raise exception 'class grade does not match the student grade' using errcode = 'foreign_key_violation';
    end if;
  end if;
  return null;
end;
$$;

alter table public.student_enrollments drop constraint student_enrollments_class_needs_grade;

create function public.fn_premium_designate(
  p_actor uuid, p_ip text, p_student uuid, p_tenant uuid, p_class uuid, p_grade text,
  p_start date, p_end date, p_time_zone text, p_phone text, p_birth_date date,
  p_contract_parent uuid, p_under14_consent boolean, p_parent_share_consent boolean
) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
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

  return v_new.id;
end;
$$;
revoke all on function public.fn_premium_designate(uuid, text, uuid, uuid, uuid, text, date, date, text, text, date, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.fn_premium_designate(uuid, text, uuid, uuid, uuid, text, date, date, text, text, date, uuid, boolean, boolean) to service_role;

create function public.fn_premium_update(
  p_actor uuid, p_ip text, p_designation uuid, p_version integer,
  p_start date, p_end date, p_time_zone text, p_phone text, p_birth_date date,
  p_contract_parent uuid, p_under14_consent boolean, p_parent_share_consent boolean
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old public.premium_designations;
  v_new public.premium_designations;
  v_fields text[];
begin
  select * into v_old from public.premium_designations d where d.id = p_designation for update;
  if not found then
    raise exception 'premium_designation_not_found' using errcode = 'P0002';
  end if;
  if v_old.version is distinct from p_version then
    raise exception 'premium_version_conflict' using errcode = 'WC194';
  end if;
  -- 익명화한 계정의 열린 지정에 휴대폰과 생년월일이 다시 들어가지 않게 한다.
  -- 회원 행은 잠그지 않는다. 지정, 해제, 탈퇴는 회원 행을 먼저 잠그므로 여기서 잠그면 순서가 뒤집힌다.
  if v_old.released_at is null
     and exists (select 1 from public.profiles p where p.id = v_old.student_id and p.is_active is false) then
    raise exception 'premium_inactive_account' using errcode = 'WC190';
  end if;
  if p_under14_consent is null or p_parent_share_consent is null then
    raise exception 'premium_invalid_input' using errcode = 'WC190';
  end if;

  if v_old.released_at is not null then
    -- 닫힌 기록은 계약 학부모와 선택 동의만 고친다(해제 뒤 동의 철회를 적는 곳).
    if (p_start, p_end, p_time_zone, p_phone, p_birth_date, p_under14_consent)
       is distinct from (v_old.start_date, v_old.end_date, v_old.time_zone, v_old.phone, v_old.birth_date, v_old.under14_consent) then
      raise exception 'premium_change_not_allowed' using errcode = 'WC195';
    end if;
  else
    if p_start is null or p_end is null or p_end < p_start
       or nullif(btrim(coalesce(p_phone, '')), '') is null
       or not coalesce(public.fn_is_valid_time_zone(p_time_zone), false) then
      raise exception 'premium_invalid_input' using errcode = 'WC190';
    end if;
    -- 제한 구간이 줄면 그 사이 리포트가 열린다. 종료일을 지난 날짜로 줄이거나, 시작한 뒤 시작을 늦추거나 시간대를 바꾸지 못한다.
    if (p_end < v_old.end_date and p_end < public.fn_local_date(now(), v_old.time_zone))
       or (public.fn_day_start(v_old.start_date, v_old.time_zone) <= now()
           and (p_start > v_old.start_date or p_time_zone <> v_old.time_zone)) then
      raise exception 'premium_change_not_allowed' using errcode = 'WC195';
    end if;
  end if;

  if p_contract_parent is not null and p_contract_parent is distinct from v_old.contract_parent_id and not exists (
    select 1 from public.parent_child_links l
     where l.parent_id = p_contract_parent and l.student_id = v_old.student_id and l.status = 'approved'
  ) then
    raise exception 'premium_parent_not_linked' using errcode = 'WC190';
  end if;

  update public.premium_designations d
     set start_date = p_start, end_date = p_end, time_zone = p_time_zone, phone = p_phone, birth_date = p_birth_date,
         contract_parent_id = p_contract_parent, under14_consent = p_under14_consent,
         parent_share_consent = p_parent_share_consent, version = d.version + 1
   where d.id = p_designation
  returning * into v_new;

  if v_new.end_date <> v_old.end_date then
    perform public.fn_premium_audit(p_actor, p_ip, 'premium_end_date', v_new,
      jsonb_build_object('end_date', v_old.end_date), jsonb_build_object('end_date', v_new.end_date));
  end if;
  if v_new.contract_parent_id is distinct from v_old.contract_parent_id then
    perform public.fn_premium_audit(p_actor, p_ip, 'premium_contract_parent', v_new,
      jsonb_build_object('contract_parent_id', v_old.contract_parent_id), jsonb_build_object('contract_parent_id', v_new.contract_parent_id));
  end if;
  if (v_new.under14_consent, v_new.parent_share_consent) is distinct from (v_old.under14_consent, v_old.parent_share_consent) then
    perform public.fn_premium_audit(p_actor, p_ip, 'premium_consent', v_new,
      jsonb_build_object('under14_consent', v_old.under14_consent, 'parent_share_consent', v_old.parent_share_consent),
      jsonb_build_object('under14_consent', v_new.under14_consent, 'parent_share_consent', v_new.parent_share_consent));
  end if;

  v_fields := array_remove(array[
    case when v_new.start_date <> v_old.start_date then 'start_date' end,
    case when v_new.time_zone <> v_old.time_zone then 'time_zone' end,
    case when v_new.phone is distinct from v_old.phone then 'phone' end,
    case when v_new.birth_date is distinct from v_old.birth_date then 'birth_date' end
  ], null);
  if cardinality(v_fields) > 0 then
    perform public.fn_premium_audit(p_actor, p_ip, 'update', v_new,
      jsonb_build_object('start_date', v_old.start_date, 'time_zone', v_old.time_zone),
      jsonb_build_object('start_date', v_new.start_date, 'time_zone', v_new.time_zone, 'fields', v_fields));
  end if;

  return v_new.version;
end;
$$;
revoke all on function public.fn_premium_update(uuid, text, uuid, integer, date, date, text, text, date, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.fn_premium_update(uuid, text, uuid, integer, date, date, text, text, date, uuid, boolean, boolean) to service_role;

-- 해제. 기록을 닫고 프리미엄 학적을 지우는 일은 늘 끝나고, 직전 소속으로 되돌리기만 따로 거절될 수 있다.
create function public.fn_premium_release(p_actor uuid, p_ip text, p_designation uuid, p_version integer)
returns table (restore_error text, class_needed boolean)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_student_id uuid;
  v_old public.premium_designations;
  v_new public.premium_designations;
  v_premium public.tenants;
  v_prev public.tenants;
  v_school_name text;
  v_graduated boolean;
  v_grade text;
  v_group_name text;
  v_class_name text;
  v_error text;
  v_class_needed boolean := false;
  v_state text;
  v_constraint text;
begin
  select d.student_id into v_student_id from public.premium_designations d where d.id = p_designation;
  if not found then
    raise exception 'premium_designation_not_found' using errcode = 'P0002';
  end if;
  -- 잠금은 아래 예외 블록 밖에서 잡는다. 블록이 되돌려지면 그 안의 잠금이 풀린다.
  select p.school_name into v_school_name from public.profiles p where p.id = v_student_id for update;
  select * into v_old from public.premium_designations d where d.id = p_designation for update;
  if v_old.released_at is not null then
    raise exception 'premium_change_not_allowed' using errcode = 'WC195';
  end if;
  if v_old.version is distinct from p_version then
    raise exception 'premium_version_conflict' using errcode = 'WC194';
  end if;
  select * into v_premium from public.tenants t where t.id = v_old.tenant_id for share;
  if v_old.prev_tenant_id is not null then
    select * into v_prev from public.tenants t where t.id = v_old.prev_tenant_id for share;
  end if;

  update public.premium_designations d set released_at = now(), version = d.version + 1
   where d.id = p_designation returning * into v_new;

  select e.status = 'graduated' into v_graduated
    from public.student_enrollments e
   where e.student_id = v_student_id and e.tenant_id = v_old.tenant_id
   order by e.school_year desc limit 1;

  update public.enrollment_changes c
     set status = 'rejected', reject_reason = '프리미엄 해제', decided_by = p_actor, decided_at = now()
   where c.student_id = v_student_id and c.tenant_id = v_old.tenant_id and c.status = 'pending';

  with gone as (
    delete from public.student_enrollments e
     where e.student_id = v_student_id and e.tenant_id = v_old.tenant_id
    returning e.*
  )
  insert into public.enrollment_changes (
    tenant_id, student_id, school_year, kind, status,
    from_grade, from_class_id, from_number, reason, base_version, requested_by, decided_by, decided_at
  )
  select g.tenant_id, g.student_id, g.school_year, 'admin_direct', 'applied',
         g.grade, g.class_id, g.number, 'correction', g.version, p_actor, p_actor, now()
    from gone g
   where v_old.prev_tenant_id is null and g.status = 'active' and g.school_year = v_premium.school_year;

  begin
    if v_old.prev_tenant_id is null then
      perform set_config('app.tenant_set_via_rpc', '1', true);
      update public.profiles p set tenant_id = null, updated_at = now() where p.id = v_student_id;
    elsif v_prev.product_kind = '프리미엄' then
      v_error := 'WC197';
    else
      -- 학년은 두 기관의 학년도가 같을 때만 지금 값을 쓴다. 다르면 옛 기관 기준으로 올라갔는지 알 수 없다.
      if v_premium.school_year = v_prev.school_year and not coalesce(v_graduated, false) then
        select sp.grade into v_grade from public.student_profiles sp
         where sp.profile_id = v_student_id and sp.grade in ('중1', '중2', '중3', '고1', '고2', '고3');
      end if;
      -- 직전 반이 지금도 그대로 있을 때만 넣는다. 옛 기관에 반을 새로 만들지 않는다.
      if v_grade is not null then
        select c.name, g.name into v_class_name, v_group_name
          from public.classes c
          left join public.class_groups g on g.id = c.group_id
         where c.id = v_old.prev_class_id and c.tenant_id = v_prev.id and c.school_year = v_prev.school_year
           and (c.group_id is null or g.deleted_at is null)
           and (c.grade is null or c.grade = v_grade);
      end if;
      v_class_needed := v_class_name is null;
      perform public.fn_admin_move_student_tenant(p_actor, v_student_id, v_prev.id, v_grade, v_group_name, v_class_name,
        case when v_class_name is not null then v_old.prev_number end);
      -- 지정 중에 학생이 고친 학교 이름을 지킨다.
      update public.profiles p set school_name = v_school_name where p.id = v_student_id;
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_constraint = constraint_name;
    if v_state in ('WC077', 'WC080', 'WC096', 'WC100')
       or (v_state = '23505' and v_constraint = 'profiles_tenant_phone_unique_idx') then
      v_error := v_state;
      v_class_needed := false;
    else
      raise;
    end if;
  end;

  perform public.fn_premium_audit(p_actor, p_ip, 'premium_release', v_new,
    '{}'::jsonb, jsonb_build_object('released_at', v_new.released_at, 'restore_error', v_error));

  return query select v_error, v_class_needed;
end;
$$;
revoke all on function public.fn_premium_release(uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.fn_premium_release(uuid, text, uuid, integer) to service_role;

-- 소속 잠금에 프리미엄 규칙을 더한다. 어느 경로든(service_role 함수 포함) 지킨다. 학생 계정에만 적용한다.
create or replace function public.fn_profiles_lock_tenant() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_changed boolean;
  v_open_tenant uuid;
begin
  if auth.role() = 'authenticated' and not public.is_admin() then
    if tg_op = 'INSERT' then
      v_changed := new.tenant_id is not null;
    else
      v_changed := new.tenant_id is distinct from old.tenant_id;
    end if;

    if v_changed
       and coalesce(current_setting('app.tenant_set_via_rpc', true), '') <> '1' then
      raise exception using errcode = 'WC070',
        message = '소속은 별도 절차로만 변경할 수 있습니다.';
    end if;
  end if;

  if new.member_type = 'student' then
    -- upsert 는 행이 있어도 INSERT 트리거를 먼저 부른다. 있는 행은 UPDATE 트리거가 본다.
    if tg_op = 'INSERT' then
      v_changed := new.tenant_id is not null and not exists (select 1 from public.profiles p where p.id = new.id);
    else
      v_changed := new.tenant_id is distinct from old.tenant_id or old.member_type is distinct from 'student';
    end if;

    if v_changed then
      select d.tenant_id into v_open_tenant from public.premium_designations d
       where d.student_id = new.id and d.released_at is null;
      if found then
        if new.tenant_id is distinct from v_open_tenant then
          raise exception using errcode = 'WC196', message = '지정을 먼저 해제해야 소속을 바꿀 수 있습니다.';
        end if;
      elsif exists (select 1 from public.tenants t where t.id = new.tenant_id and t.product_kind = '프리미엄') then
        raise exception using errcode = 'WC197', message = '프리미엄 기관에는 지정으로만 들어갈 수 있습니다.';
      end if;
    end if;
  end if;

  return new;
end;
$$;
