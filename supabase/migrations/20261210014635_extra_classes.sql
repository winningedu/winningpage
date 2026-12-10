-- 학생 추가 반(QA65 고객 약속). 학생은 student_enrollments 에 주 학급 하나를 그대로 두고,
-- 이 서버 전용 테이블에 같은 학년도의 추가 반을 더한다. 브라우저는 읽지도 쓰지도 않는다(RLS 정책 없음, 권한 회수).
-- 추가와 제거는 enrollment_changes 에 kind extra_add, extra_remove 로 남기고, 학생 본인은 이 두 kind 를 읽지 못한다.

create table public.student_extra_classes (
  tenant_id uuid not null,
  student_id uuid not null,
  school_year smallint not null,
  class_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint student_extra_classes_pkey primary key (student_id, school_year, class_id),
  constraint student_extra_classes_class_tenant_year_fkey
    foreign key (class_id, tenant_id, school_year) references public.classes (id, tenant_id, school_year),
  constraint student_extra_classes_enrollment_fkey
    foreign key (student_id, school_year) references public.student_enrollments (student_id, school_year) on delete cascade,
  constraint student_extra_classes_tenant_id_fkey
    foreign key (tenant_id) references public.tenants (id)
);

comment on table public.student_extra_classes is
  '학생의 같은 학년도 추가 반(주 학급은 student_enrollments). 서버 전용. 추가 반은 학생 학년의 반이거나 다학년 반이다. 주 학급이 비거나 졸업하거나 학년이 맞지 않게 바뀌거나 추가 반이 주 학급이 되면 비워진다. 학적 행이 지워지면(소속 변경, 해제) 함께 지워진다.';

create index student_extra_classes_class_idx on public.student_extra_classes (class_id);
create index student_extra_classes_tenant_year_idx on public.student_extra_classes (tenant_id, school_year);

alter table public.student_extra_classes enable row level security;

revoke all on table public.student_extra_classes from anon;
revoke all on table public.student_extra_classes from authenticated;
grant all on table public.student_extra_classes to service_role;

create or replace trigger trg_qa_admin_write_block before insert or delete or update on public.student_extra_classes for each statement execute function public.fn_block_qa_admin_write();

-- 추가 반 이력 kind 를 더한다.
alter table public.enrollment_changes drop constraint enrollment_changes_kind_check;
alter table public.enrollment_changes
  add constraint enrollment_changes_kind_check
  check (kind = any (array['signup', 'self_assign', 'request', 'homeroom_edit', 'admin_direct', 'pool_assign', 'rollover', 'confirm', 'extra_add', 'extra_remove']));

-- 추가 반 하나를 더한다. 기관 행 공유 잠금, 올해 학적 행 FOR UPDATE 순서는 fn_enrollment_update 와 같다.
-- 이미 있으면 아무것도 하지 않고 false, 실제로 더했을 때만 이력을 남기고 true 를 돌려준다.
create or replace function public.fn_extra_class_add(p_student uuid, p_class uuid, p_actor uuid, p_tenant uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare
  v_year integer;
  v_enr public.student_enrollments;
  v_teacher uuid;
  v_proxy uuid;
  v_rows integer;
begin
  select t.school_year into v_year from public.tenants t where t.id = p_tenant for share;
  if v_year is null then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;

  select e.* into v_enr
    from public.student_enrollments e
   where e.student_id = p_student and e.tenant_id = p_tenant and e.school_year = v_year
     for update;
  if not found then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;

  insert into public.student_extra_classes (tenant_id, student_id, school_year, class_id, created_by)
  values (p_tenant, p_student, v_year, p_class, p_actor)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return false;
  end if;

  select a.teacher_id, a.proxy_session_id into v_teacher, v_proxy from public.fn_console_actor(p_actor) a;
  insert into public.enrollment_changes (
    tenant_id, student_id, school_year, kind, status,
    to_grade, to_class_id,
    requested_by, decided_by, decided_teacher_id, proxy_session_id, decided_at
  ) values (
    p_tenant, p_student, v_year, 'extra_add', 'applied',
    v_enr.grade, p_class,
    p_actor, p_actor, v_teacher, v_proxy, now()
  );
  return true;
end;
$$;

revoke all on function public.fn_extra_class_add(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_extra_class_add(uuid, uuid, uuid, uuid) to service_role;

-- 추가 반 검증. 올해 학적이 재학 중이고 주 학급이 있어야 하고(WC115), 주 학급과 달라야 하고(WC116),
-- 반의 학년이 비어 있거나(다학년) 학생 학년과 같아야 한다(WC117, fn_class_grade_match 와 같은 규칙).
create or replace function public.fn_extra_class_valid()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_enr public.student_enrollments;
  v_grade text;
begin
  select e.* into v_enr
    from public.student_enrollments e
   where e.student_id = new.student_id and e.school_year = new.school_year;
  if not found or v_enr.tenant_id <> new.tenant_id then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;
  if v_enr.status <> 'active' or v_enr.class_id is null then
    raise exception 'extra class needs an active primary class' using errcode = 'WC115';
  end if;
  if new.class_id = v_enr.class_id then
    raise exception 'extra class is the primary class' using errcode = 'WC116';
  end if;
  -- 다른 기관이나 다른 학년도의 반은 존재 여부와 학년을 알리지 않고 없는 것과 같게 WC081 로 막는다.
  select c.grade into v_grade from public.classes c
   where c.id = new.class_id and c.tenant_id = new.tenant_id and c.school_year = new.school_year;
  if not found then
    raise exception 'class not found' using errcode = 'WC081';
  end if;
  if v_grade is not null and v_grade is distinct from v_enr.grade then
    raise exception 'extra class grade does not match the student grade' using errcode = 'WC117';
  end if;
  return new;
end;
$$;

revoke all on function public.fn_extra_class_valid() from public, anon, authenticated;
grant execute on function public.fn_extra_class_valid() to service_role;

create trigger trg_student_extra_classes_valid
  before insert on public.student_extra_classes
  for each row execute function public.fn_extra_class_valid();

-- 추가 반 하나를 지운다. 잠금 순서는 추가와 같다. 실제로 지웠을 때만 이력을 남기고 true, 없으면 false.
create or replace function public.fn_extra_class_remove(p_student uuid, p_class uuid, p_actor uuid, p_tenant uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare
  v_year integer;
  v_enr public.student_enrollments;
  v_teacher uuid;
  v_proxy uuid;
  v_rows integer;
begin
  select t.school_year into v_year from public.tenants t where t.id = p_tenant for share;
  if v_year is null then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;

  select e.* into v_enr
    from public.student_enrollments e
   where e.student_id = p_student and e.tenant_id = p_tenant and e.school_year = v_year
     for update;
  if not found then
    raise exception 'enrollment not found' using errcode = 'WC081';
  end if;

  delete from public.student_extra_classes x
   where x.student_id = p_student and x.school_year = v_year and x.class_id = p_class;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return false;
  end if;

  select a.teacher_id, a.proxy_session_id into v_teacher, v_proxy from public.fn_console_actor(p_actor) a;
  insert into public.enrollment_changes (
    tenant_id, student_id, school_year, kind, status,
    from_grade, from_class_id,
    requested_by, decided_by, decided_teacher_id, proxy_session_id, decided_at
  ) values (
    p_tenant, p_student, v_year, 'extra_remove', 'applied',
    v_enr.grade, p_class,
    p_actor, p_actor, v_teacher, v_proxy, now()
  );
  return true;
end;
$$;

revoke all on function public.fn_extra_class_remove(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_extra_class_remove(uuid, uuid, uuid, uuid) to service_role;

-- 학적이 바뀌어 맞지 않게 된 추가 반을 비운다. 주 학급이 비거나 졸업하면 모두, 아니면 새 주 학급과 같은 반과
-- 학년이 비어 있지 않은데 학생 학년과 다른 반만 지운다. 지운 반마다 extra_remove 이력을 남긴다(주체는 updated_by,
-- 학년은 바뀐 뒤 학년). 학년도 넘기기와 소속 변경은 학적 행을 새로 만들거나 지우는 것이라 이 트리거를 타지 않는다.
create or replace function public.fn_extra_class_cleanup()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_teacher uuid;
  v_proxy uuid;
begin
  select a.teacher_id, a.proxy_session_id into v_teacher, v_proxy from public.fn_console_actor(new.updated_by) a;
  with gone as (
    delete from public.student_extra_classes x
     using public.classes c
     where c.id = x.class_id
       and x.student_id = new.student_id and x.school_year = new.school_year
       and (new.class_id is null
            or new.status = 'graduated'
            or x.class_id = new.class_id
            or (c.grade is not null and c.grade is distinct from new.grade))
    returning x.tenant_id, x.class_id
  )
  insert into public.enrollment_changes (
    tenant_id, student_id, school_year, kind, status,
    from_grade, from_class_id,
    requested_by, decided_by, decided_teacher_id, proxy_session_id, decided_at
  )
  select g.tenant_id, new.student_id, new.school_year, 'extra_remove', 'applied',
         new.grade, g.class_id,
         new.updated_by, new.updated_by, v_teacher, v_proxy, now()
    from gone g;
  return null;
end;
$$;

revoke all on function public.fn_extra_class_cleanup() from public, anon, authenticated;
grant execute on function public.fn_extra_class_cleanup() to service_role;

create trigger trg_student_enrollments_extra_class_cleanup
  after update of class_id, grade, status on public.student_enrollments
  for each row
  when (old.class_id is distinct from new.class_id
        or old.grade is distinct from new.grade
        or old.status is distinct from new.status)
  execute function public.fn_extra_class_cleanup();

-- 빈 반 삭제(20261124011354_class_delete_if_empty.sql)에 추가 반을 더한다. 추가 반으로 쓰는 학생이 있는 반은
-- 주 학급 학생이 없어도 지우지 않는다(추가 반 FK 는 cascade 가 없어 지우려 하면 오류가 나므로, 오류 대신 같은 빈 결과로 막는다).
create or replace function public.fn_class_delete(p_class_id uuid, p_tenant uuid)
returns table (id uuid, grade text, name text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  perform 1 from public.classes c where c.id = p_class_id and c.tenant_id = p_tenant for update;
  return query
    delete from public.classes c
     where c.id = p_class_id
       and c.tenant_id = p_tenant
       and not exists (select 1 from public.student_enrollments e where e.class_id = c.id)
       and not exists (select 1 from public.student_extra_classes x where x.class_id = c.id)
       and not exists (select 1 from public.roster_pending_students p where p.class_id = c.id)
       and not exists (select 1 from public.teacher_class_assignments a where a.class_id = c.id)
    returning c.id, c.grade, c.name;
end;
$$;

revoke all on function public.fn_class_delete(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_class_delete(uuid, uuid) to service_role;

-- 그룹 삭제(WC086)의 재학생 수에 추가 반을 더한다. 주 학급이나 추가 반이 그룹의 올해 학급에 있는 재학생을 한 번씩만 센다.
create or replace function public.fn_group_soft_delete(p_group uuid, p_actor uuid, p_tenant uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare
  v_group public.class_groups;
  v_active integer;
begin
  select * into v_group from public.class_groups g where g.id = p_group for update;
  if not found or v_group.tenant_id <> p_tenant then
    raise exception 'class group not found' using errcode = 'WC087';
  end if;
  if v_group.deleted_at is not null then
    return;
  end if;

  select count(*) into v_active
    from (
      select e.student_id
        from public.student_enrollments e
        join public.classes c on c.id = e.class_id
        join public.tenants t on t.id = c.tenant_id and t.school_year = c.school_year
       where c.group_id = p_group and e.status = 'active'
      union
      select x.student_id
        from public.student_extra_classes x
        join public.student_enrollments e on e.student_id = x.student_id and e.school_year = x.school_year
        join public.classes c on c.id = x.class_id
        join public.tenants t on t.id = c.tenant_id and t.school_year = c.school_year
       where c.group_id = p_group and e.status = 'active'
    ) s;
  if v_active > 0 then
    raise exception 'class group still has active students' using errcode = 'WC086', detail = v_active::text;
  end if;

  update public.class_groups g set deleted_at = now() where g.id = p_group;
end;
$$;

revoke all on function public.fn_group_soft_delete(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_group_soft_delete(uuid, uuid, uuid) to service_role;

-- 학생 본인은 추가 반 이력(extra_add, extra_remove)을 읽지 못한다. 교사와 관리자는 서버를 통해 읽는다.
drop policy enrollment_changes_select_own on public.enrollment_changes;
create policy enrollment_changes_select_own on public.enrollment_changes
  for select to authenticated
  using (student_id = auth.uid() and kind <> all (array['extra_add', 'extra_remove']));
