-- 기관 "프리미엄스쿨"을 "위닝에듀 프리미엄"으로 이름을 바꾸고 프리미엄 기관으로 연다. 2027-01-04 오픈 때 vip.winningedu.com 을 연 다음, 계정을 발급하기 전에 한 번 실행한다.
--  1. 학년도를 2026 에서 2027 로 맞춘다. 위닝의 명단이 "2027.3 기준" 학년이라, 2026 으로 두면 3월에 명단을 올릴 때
--     학년이 하나씩 오르고 고3 이 졸업으로 처리된다(rosterModeOf). 기관, 반, 가입 전 명단, 남는 학적을 함께 옮긴다.
--  2. 이미 가입해 명단에도 있는 학생은 지정할 수 있게 이 기관의 학적과 소속을 먼저 비운다. 계정과 로그인은 그대로다.
--     저장소가 공개라 이름을 적지 않고 그룹으로 가리킨다. 그룹마다 한 명이 아니면 멈춘다.
--  3. 20261230043500_premium_tenant_create.sql 로 만든 빈 기관 "위닝에듀 프리미엄"을 지우고, 그 이름을 이 기관이 쓴다.
--     소속 코드는 그대로다. 빈 기관에 반, 서비스, 카드가 생겼으면 지우지 않고 멈춘다(회원과 선생님은 외래키가 막는다).
--  4. 종류를 "프리미엄"으로 바꾸고 서비스 6개를 켠다.
-- 대상 DB: Winning prod ykrpjcsubmbenfcnwlzd 만. dev 에는 이 기관이 없어 로컬 스택에서 시험한다.
-- 접근 기록: 회원 계정이 없는 uwellnow 직원의 작업이라 행위자를 'uwellnow' 로 남긴다. 서비스 6개는 트리거가, 이름과 종류와 학년도는 이 파일이 넣는다.
-- 멱등: "위닝에듀 프리미엄"의 종류가 이미 "프리미엄"이면 아무것도 바꾸지 않는다.

begin;

-- 이 트랜잭션의 설정 변경 기록에 남는 행위자다. 'uwellnow' 는 회원 계정이 없는 uwellnow 직원의 작업이라는 뜻이다.
set local app.actor_login_id = 'uwellnow';

do $$
declare
  -- 이미 가입했고 이번에 프리미엄 회원으로 지정할 학생의 그룹(위닝 답 2027-01-01). 그룹마다 한 명이다.
  c_rejoin constant text[] := array['P27A', 'PHA'];
  c_name constant text := '위닝에듀 프리미엄';
  v_tenant uuid;
  v_empty uuid;
  v_students uuid[];
  v_classes integer;
  v_pending integer;
  v_kept integer;
  v_kind text;
begin
  if exists (select 1 from public.tenants t where t.name = c_name and t.product_kind = '프리미엄') then
    raise notice '이미 열려 있다. 바꾼 것 없음';
    return;
  end if;
  select t.id into strict v_tenant from public.tenants t where t.name = '프리미엄스쿨' for update;
  select t.id into strict v_empty from public.tenants t where t.name = c_name for update;
  if not exists (select 1 from public.tenants t where t.id = v_tenant and t.school_year = 2026) then
    raise exception '학년도가 2026 이 아니다';
  end if;
  -- 명단 적용과 같은 잠금을 잡아, 도는 동안 새 명단이 들어오지 않게 한다.
  perform public.fn_roster_pending_lock(v_tenant, 2026);
  perform public.fn_roster_pending_lock(v_tenant, 2027);

  select coalesce(array_agg(e.student_id), '{}') into v_students
    from public.student_enrollments e
    join public.classes k on k.id = e.class_id
    join public.class_groups g on g.id = k.group_id
   where e.tenant_id = v_tenant and e.school_year = 2026 and g.name = any (c_rejoin);
  if cardinality(v_students) <> cardinality(c_rejoin) then
    raise exception '비울 학생 수가 다르다: %', cardinality(v_students);
  end if;
  delete from public.student_enrollments e where e.tenant_id = v_tenant and e.student_id = any (v_students);
  update public.profiles p set tenant_id = null where p.id = any (v_students) and p.tenant_id = v_tenant;

  -- 외래키가 (반, 기관, 학년도)를 함께 보므로 한 문장에서 같이 옮긴다.
  with k as (
    update public.classes c set school_year = 2027 where c.tenant_id = v_tenant and c.school_year = 2026 returning 1
  ), r as (
    update public.roster_pending_students p set school_year = 2027
     where p.tenant_id = v_tenant and p.school_year = 2026 returning 1
  ), e as (
    update public.student_enrollments s set school_year = 2027
     where s.tenant_id = v_tenant and s.school_year = 2026 returning 1
  )
  select (select count(*) from k), (select count(*) from r), (select count(*) from e)
    into v_classes, v_pending, v_kept;

  if exists (select 1 from public.classes c where c.tenant_id = v_empty)
    or exists (select 1 from public.tenant_service_settings s where s.tenant_id = v_empty)
    or exists (select 1 from public.program_categories p where v_empty = any (p.tenant_ids)) then
    raise exception '지울 기관이 비어 있지 않다';
  end if;
  delete from public.tenants t where t.id = v_empty;

  select t.product_kind into v_kind from public.tenants t where t.id = v_tenant;
  update public.tenants t set name = c_name, school_year = 2027, product_kind = '프리미엄' where t.id = v_tenant;
  -- 트리거는 계약 칸만 보므로 이름과 종류와 학년도는 직접 남긴다. 'uwellnow' 는 회원 계정이 없는 uwellnow 직원의 작업이다.
  insert into public.admin_access_logs (actor_login_id, actor_kind, action, resource_key, tenant_id, target_id, meta)
  values ('uwellnow', 'hq', 'settings_change', 'tenants', v_tenant, v_tenant, jsonb_build_object(
    'before', jsonb_build_object('name', '프리미엄스쿨', 'school_year', 2026, 'product_kind', v_kind),
    'after', jsonb_build_object('name', c_name, 'school_year', 2027, 'product_kind', '프리미엄'),
    'deleted_empty_tenant_id', v_empty));

  insert into public.tenant_service_settings (tenant_id, program_key, enabled)
  select v_tenant, k.program_key, true
    from unnest(array['diagnose', 'target', 'growth', 'suhaeng', 'inquiry', 'selfeval']) as k(program_key)
  on conflict (tenant_id, program_key) do nothing;

  raise notice '비운 학생 %, 옮긴 반 %, 가입 전 명단 %, 남은 학적 %', cardinality(v_students), v_classes, v_pending, v_kept;
end
$$;

commit;

-- 실행 기록: 아직 실행하지 않았다.
