-- 소속 한정 상품 표시 기준(어드민 PRD-04#6.3): 학생을 지정하면 호출자 본인과 그 학생의 소속만 센다.
-- 지정하지 않으면 전처럼 본인과 연결된 상대를 센다. 신청 때의 서버 검사(fn_tenant_matches)는 이미 이 기준이다.
-- 본문은 20261123153447 의 정의에서 연결 상대 갈래에 조건 하나를 더했다. 시그니처가 같아 권한, SECURITY DEFINER, search_path 는 이어진다.

CREATE OR REPLACE FUNCTION "public"."fn_matched_tenant_ids"("p_student_profile_id" "uuid" DEFAULT NULL::"uuid") RETURNS "uuid"[]
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_caller uuid := auth.uid();
  v_ids    uuid[];
begin
  if v_caller is null then
    return '{}';
  end if;

  select coalesce(array_agg(distinct id), '{}')
    into v_ids
    from (
      -- 본인.
      select p.tenant_id as id
        from public.profiles p
       where p.id = v_caller and p.tenant_id is not null

      union all

      -- parent_child_links 로 연결된(approved) 상대 전원.
      select p.tenant_id as id
        from public.parent_child_links l
        join public.profiles p
          on p.id = case when l.parent_id = v_caller then l.student_id
                         when l.student_id = v_caller then l.parent_id
                    end
       where l.status = 'approved'
         and (l.parent_id = v_caller or l.student_id = v_caller)
         and p.tenant_id is not null
         -- 학생을 지정한 화면(학부모의 주문 화면)에서는 다른 연결 상대의 소속을 세지 않는다.
         and (p_student_profile_id is null or p_student_profile_id = v_caller)

      union all

      -- p_student_profile_id 가 주어지고 호출자와 연결돼 있으면 그 학생.
      select p.tenant_id as id
        from public.profiles p
       where p_student_profile_id is not null
         and p.id = p_student_profile_id
         and p.tenant_id is not null
         and public.fn_is_linked_pair(v_caller, p_student_profile_id)
    ) as ids;

  return v_ids;
end;
$$;
