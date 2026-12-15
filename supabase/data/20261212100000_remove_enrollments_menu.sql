-- admin_resources 에서 구 메뉴 「수강 신청 내역」(key = 'enrollments')과 그 권한 행을 지운다(REV-01#1.10 5단계).
-- 권한 행은 admin_role_permissions(역할별)와 admin_member_permissions(구성원별)의 resource_key = 'enrollments' 행이다.
-- 두 권한 테이블의 resource_key 는 admin_resources(key) 를 ON DELETE CASCADE 로 참조한다.
-- 그래서 권한 행을 먼저 각각 DELETE ... RETURNING 으로 지우고, 메뉴 행도 DELETE ... RETURNING 으로 지워 지운 내용을 접근 기록에 남긴다
-- (cascade 로 지워진 행은 RETURNING 에 나오지 않으므로 권한 행을 직접 지운다).
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 이 파일은 마이그레이션 20261211075620_drop_removed_admin_menu_objects.sql 과 그 코드가 해당 DB 에 배포된 뒤에 실행한다
-- (2026-12-12 기준 세 DB 모두 배포됨).
-- 실행마다 소유자의 승인을 받는다.
-- 실행 전에 아래 app.approver_email 을 실행을 승인한 소유자의 이메일로 바꾼다. 바꾸지 않으면 실패한다.
-- 멱등: 지울 행이 없으면 아무것도 바꾸지 않고 접근 기록도 남기지 않는다. 접근 기록은 전체 삭제에 1행만 남긴다.

begin;

set local app.approver_email = '';

do $$
begin
  if current_setting('app.approver_email') not like '%@%' then
    raise exception 'app.approver_email 에 승인한 소유자의 이메일을 적는다';
  end if;
end $$;

-- 1) 실행 전 확인 (읽기 전용)
select key, group_title, label, sort_order, is_active from public.admin_resources where key = 'enrollments';
select role_id, resource_key, level from public.admin_role_permissions where resource_key = 'enrollments' order by role_id;
select * from public.admin_member_permissions where resource_key = 'enrollments';

-- 2) 삭제와 접근 기록
-- PostgreSQL 은 WITH 안의 데이터 변경 문을 모두 같은 스냅샷에서 실행하고 서로의 효과는 RETURNING 으로만 주고받는다.
-- 외래키 cascade 는 문장이 끝난 뒤 트리거로 돌고, 그때는 두 권한 삭제가 이미 끝나 있어 cascade 가 지울 행이 남지 않는다.
-- 그래서 세 DELETE 를 한 문장에 두어도 권한 행은 각자의 RETURNING 에 모두 잡힌다. 한 문장이라 접근 기록도 1행만 쓴다.
-- 세 CTE 중 하나라도 지운 행이 있을 때만 기록하고, 다시 실행하면 지운 행이 없어 기록도 남지 않는다.
with deleted_role as (
  delete from public.admin_role_permissions
  where resource_key = 'enrollments'
  returning *
),
deleted_member as (
  delete from public.admin_member_permissions
  where resource_key = 'enrollments'
  returning *
),
deleted_menu as (
  delete from public.admin_resources
  where key = 'enrollments'
  returning *
)
insert into public.admin_access_logs (actor_kind, actor_email, profile_id, action, resource_key, reason, meta)
select
  'hq',
  current_setting('app.approver_email'),
  (select p.id from public.profiles p where p.email = current_setting('app.approver_email') limit 1),
  'settings_change',
  'adminRoles',
  '20261212100000_remove_enrollments_menu.sql: 구 메뉴 수강 신청 내역 삭제(REV-01#1.10)',
  jsonb_build_object(
    'before', jsonb_build_object(
      'role_permissions', coalesce((select jsonb_agg(to_jsonb(r)) from deleted_role r), '[]'::jsonb),
      'member_permissions', coalesce((select jsonb_agg(to_jsonb(m)) from deleted_member m), '[]'::jsonb),
      'resource', (select to_jsonb(d) from deleted_menu d)
    ),
    'menu', jsonb_build_object('key', 'enrollments', 'label', '수강 신청 내역')
  )
where exists (select 1 from deleted_role)
   or exists (select 1 from deleted_member)
   or exists (select 1 from deleted_menu);

-- 3) 실행 후 확인 (읽기 전용): 세 조회 모두 0행이어야 한다
select key, group_title, label, sort_order, is_active from public.admin_resources where key = 'enrollments';
select role_id, resource_key, level from public.admin_role_permissions where resource_key = 'enrollments' order by role_id;
select * from public.admin_member_permissions where resource_key = 'enrollments';

commit;

-- 실행 기록
-- 2026-12-15, 승인: 소유자
-- dev gjowqdiopinhixfivnkx: 실행 전 메뉴 1행, 역할 권한 1행, 구성원 권한 0행. 실행 후 모두 0행, 접근 기록 1행. 다시 실행: 변경 없음, 기록 1행 그대로.
-- Winning prod ykrpjcsubmbenfcnwlzd: 실행 전 메뉴 1행, 역할 권한 0행, 구성원 권한 0행. 실행 후 모두 0행, 접근 기록 1행.
-- Schoolmentor prod aalujumpwlnwlemnqrus: 실행 전 메뉴 1행, 역할 권한 1행, 구성원 권한 0행. 실행 후 모두 0행, 접근 기록 1행.
