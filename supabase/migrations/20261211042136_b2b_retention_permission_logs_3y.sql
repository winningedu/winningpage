-- fn_purge_b2b_retention: 권한 변경 내역의 접근 로그는 2년이 아니라 3년 뒤에 지운다(개인정보의 안전성 확보조치 기준 제5조 3항).
-- 함수 본문만 바꾼다. 서명과 실행 권한(service_role 전용)은 그대로다.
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
