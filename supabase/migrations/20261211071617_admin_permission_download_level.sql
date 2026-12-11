-- 관리자 권한에 다운로드 단계를 둔다(REV-01#18: 다운로드는 조회와 따로 권한으로 막을 수 있다).
-- 단계는 view < download < edit 이고 none 은 무엇이 있든 잠근다. 코드의 ADMIN_LEVELS 와 같은 순서다.
-- 기존 역할과 멤버에게는 주지 않는다(데이터 SQL 없음). 함수 서명이 같아 EXECUTE 권한은 그대로 남는다.

alter table public.admin_role_permissions
  drop constraint admin_role_permissions_level_check,
  add constraint admin_role_permissions_level_check
    check (level in ('edit', 'download', 'view', 'none'));

alter table public.admin_member_permissions
  drop constraint admin_member_permissions_level_check,
  add constraint admin_member_permissions_level_check
    check (level in ('edit', 'download', 'view', 'none'));

CREATE OR REPLACE FUNCTION "public"."fn_admin_effective_permissions"("p_profile_id" "uuid") RETURNS TABLE("resource_key" "text", "level" "text")
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  with member as (
    select m.profile_id, m.role_id, m.status, r.is_super
      from public.admin_members m
      left join public.admin_roles r on r.id = m.role_id
     where m.profile_id = p_profile_id
  ),
  -- 정지, 미활성화는 어떤 항목을 갖고 있든 전부 무효다.
  active_member as (
    select * from member where status = 'active'
  ),
  granted as (
    -- 묶음이 준 것
    select rp.resource_key, rp.level
      from active_member am
      join public.admin_role_permissions rp on rp.role_id = am.role_id
     where not coalesce(am.is_super, false)
    union all
    -- 사람에게 직접 준 것
    select mp.resource_key, mp.level
      from active_member am
      join public.admin_member_permissions mp on mp.profile_id = am.profile_id
     where not coalesce(am.is_super, false)
  )
  -- 최고 관리자는 전 메뉴 edit 으로 단락한다(새 메뉴 자동 포함).
  select res.key, 'edit'::text
    from public.admin_resources res, active_member am
   where coalesce(am.is_super, false) and res.is_active
  union all
  select g.resource_key,
         case
           -- 규칙 1: none 이 하나라도 있으면 무조건 잠근다.
           when bool_or(g.level = 'none') then 'none'
           -- 규칙 2: 남은 것 중 가장 높은 수준.
           when bool_or(g.level = 'edit') then 'edit'
           when bool_or(g.level = 'download') then 'download'
           else 'view'
         end
    from granted g
   group by g.resource_key;
$$;

CREATE OR REPLACE FUNCTION "public"."fn_admin_can"("p_resource" "text", "p_need" "text" DEFAULT 'view'::"text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  select exists (
    select 1
      from public.fn_admin_effective_permissions(auth.uid()) p
     where p.resource_key = p_resource
       and (p.level = 'edit'
         or (p.level = 'download' and p_need in ('view', 'download'))
         or (p.level = 'view' and p_need = 'view'))
  );
$$;

CREATE OR REPLACE FUNCTION "public"."fn_console_actor"("p_profile_id" "uuid") RETURNS TABLE("kind" "text", "tenant_id" "uuid", "teacher_id" "uuid", "class_ids" "uuid"[], "proxy_session_id" "uuid", "must_change_password" boolean)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_teacher public.teachers;
  v_session public.proxy_sessions;
begin
  select * into v_teacher
    from public.teachers t
   where t.profile_id = p_profile_id and t.status = 'active' and t.deleted_at is null;

  if found then
    return query select
      v_teacher.role, v_teacher.tenant_id, v_teacher.id,
      coalesce((select array_agg(a.class_id order by a.class_id)
                  from public.teacher_class_assignments a
                  join public.classes c on c.id = a.class_id
                  join public.tenants tn on tn.id = c.tenant_id and tn.school_year = c.school_year
                 where a.teacher_id = v_teacher.id), '{}'::uuid[]),
      null::uuid, v_teacher.must_change_password;
    return;
  end if;

  -- 읽기 전용 사유는 view 권한으로도, 다른 사유는 edit 권한이 있어야 대행이다.
  select s.* into v_session
    from public.proxy_sessions s
    join public.profiles p on p.id = s.admin_profile_id and p.role = 'admin'
   where s.admin_profile_id = p_profile_id and s.ended_at is null and s.expires_at > now()
     and exists (
       select 1 from public.fn_admin_effective_permissions(p_profile_id) ep
        where ep.resource_key = 'teacherConsoleProxy'
          and (ep.level = 'edit' or (s.reason = 'read_only' and ep.level in ('view', 'download'))));

  if found then
    return query select
      'hq_proxy'::text, v_session.tenant_id, null::uuid, '{}'::uuid[], v_session.id, false;
    return;
  end if;

  return query select 'none'::text, null::uuid, null::uuid, '{}'::uuid[], null::uuid, null::boolean;
end;
$$;
