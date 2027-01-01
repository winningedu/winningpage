-- 위닝에듀 운영의 기관 "프리미엄스쿨"에서 담당 선생님이 없는 반의 가입 전 명단과 빈 반을 지운다(2026-12-31 이석희 부사장님 요청).
-- 대상 DB: Winning prod ykrpjcsubmbenfcnwlzd. dev에는 이 기관이 없어 실행하지 않는다.
-- 지우는 명단은 모두 담당 선생님이 있는 반에 이름, 학년, 그룹이 같은 줄이 있는 중복이다. 하나라도 아니면 멈춘다.
-- 멱등: 두 번째 실행은 지울 줄이 없어 바뀌는 것이 없다.

begin;

do $$
declare
  v_tenant uuid;
  v_year smallint;
  v_rows integer;
  v_twins integer;
  v_classes integer := 0;
  c record;
begin
  select id, school_year into strict v_tenant, v_year from public.tenants where name = '프리미엄스쿨';
  -- 명단 적용과 같은 잠금을 잡아, 도는 동안 새 명단이 들어오지 않게 한다.
  perform public.fn_roster_pending_lock(v_tenant, v_year);

  create temp table no_teacher on commit drop as
  select k.id, k.group_id from public.classes k
   where k.tenant_id = v_tenant and k.school_year = v_year
     and not exists (select 1 from public.teacher_class_assignments a where a.class_id = k.id);

  select count(*), count(*) filter (where exists (
    select 1 from public.roster_pending_students q
      join public.classes k on k.id = q.class_id
     where q.tenant_id = v_tenant and q.school_year = v_year
       and exists (select 1 from public.teacher_class_assignments a where a.class_id = k.id)
       and btrim(q.name) = btrim(p.name) and q.grade is not distinct from p.grade
       and k.group_id is not distinct from n.group_id))
    into v_rows, v_twins
    from public.roster_pending_students p join no_teacher n on n.id = p.class_id;
  if v_rows <> v_twins or v_rows > 32 then
    raise exception '중복이 아닌 명단이 있거나 줄 수가 다르다: 전체 %, 중복 %', v_rows, v_twins;
  end if;

  delete from public.roster_pending_students p using no_teacher n where n.id = p.class_id;

  -- 학생, 추가 반, 명단, 선생님이 하나라도 있으면 이 함수가 지우지 않는다.
  for c in select id from no_teacher loop
    perform 1 from public.fn_class_delete(c.id, v_tenant);
    if found then v_classes := v_classes + 1; end if;
  end loop;
  raise notice '지운 명단 %, 지운 반 %', v_rows, v_classes;
end
$$;

commit;

-- 실행 기록
-- 2026-12-31 Winning prod(ykrpjcsubmbenfcnwlzd): 2회 실행, 모두 exit 0. 첫 실행에 가입 전 명단 32줄과 빈 반 14개를 지움, 두 번째 실행은 바뀐 것 0.
-- 실행 뒤 반 6개(P27A, P27B, P27C, P27D의 2반과 PHA, PHB의 1반), 가입 전 명단 32줄, 가입한 학생 2명.
