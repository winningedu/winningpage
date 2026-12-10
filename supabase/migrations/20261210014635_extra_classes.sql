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
