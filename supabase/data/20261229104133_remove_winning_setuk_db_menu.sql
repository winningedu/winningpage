-- admin_resources 에서 준비 중이던 메뉴 「위닝 세특 DB」(key = 'winningSetukDb')와 그 권한 행을 지운다.
-- 권한 행은 admin_role_permissions(역할별)와 admin_member_permissions(구성원별)의 resource_key = 'winningSetukDb' 행이다.
-- 두 권한 테이블의 resource_key 는 admin_resources(key) 를 ON DELETE CASCADE 로 참조한다.
-- 그래서 권한 행을 먼저 각각 DELETE ... RETURNING 으로 지우고, 메뉴 행도 DELETE ... RETURNING 으로 지워 지운 내용을 접근 기록에 남긴다
-- (cascade 로 지워진 행은 RETURNING 에 나오지 않으므로 권한 행을 직접 지운다).
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 예상 행 수(세 DB 모두): 메뉴 1행, 역할 권한 1행, 구성원 권한 0행.
-- 이 파일은 메뉴 키를 지운 코드가 해당 DB 를 쓰는 사이트에 배포된 뒤에 실행한다.
-- 먼저 실행하면 아직 옛 코드인 사이트에는 그 메뉴의 권한 행이 없어진다.
-- 실행마다 소유자의 승인을 받는다. 접근 기록의 actor_email 은 승인한 소유자다.
-- 멱등: 지울 행이 없으면 아무것도 바꾸지 않고 접근 기록도 남기지 않는다. 접근 기록은 전체 삭제에 1행만 남긴다.

begin;

set local app.approver_email = 'hyunsoo@uwellnow.com';

-- 1) 실행 전 확인 (읽기 전용)
select key, group_title, label, sort_order, is_active from public.admin_resources where key = 'winningSetukDb';
select role_id, resource_key, level from public.admin_role_permissions where resource_key = 'winningSetukDb' order by role_id;
select * from public.admin_member_permissions where resource_key = 'winningSetukDb';

-- 2) 삭제와 접근 기록
-- PostgreSQL 은 WITH 안의 데이터 변경 문을 모두 같은 스냅샷에서 실행하고 서로의 효과는 RETURNING 으로만 주고받는다.
-- 외래키 cascade 는 문장이 끝난 뒤 트리거로 돌고, 그때는 두 권한 삭제가 이미 끝나 있어 cascade 가 지울 행이 남지 않는다.
-- 그래서 세 DELETE 를 한 문장에 두어도 권한 행은 각자의 RETURNING 에 모두 잡힌다. 한 문장이라 접근 기록도 1행만 쓴다.
-- 세 CTE 중 하나라도 지운 행이 있을 때만 기록하고, 다시 실행하면 지운 행이 없어 기록도 남지 않는다.
with deleted_role as (
  delete from public.admin_role_permissions
  where resource_key = 'winningSetukDb'
  returning *
),
deleted_member as (
  delete from public.admin_member_permissions
  where resource_key = 'winningSetukDb'
  returning *
),
deleted_menu as (
  delete from public.admin_resources
  where key = 'winningSetukDb'
  returning *
)
insert into public.admin_access_logs (actor_kind, actor_email, profile_id, action, resource_key, reason, meta)
select
  'hq',
  current_setting('app.approver_email'),
  (select p.id from public.profiles p where p.email = current_setting('app.approver_email') limit 1),
  'settings_change',
  'adminRoles',
  '20261229104133_remove_winning_setuk_db_menu.sql: 준비 중이던 메뉴 위닝 세특 DB 삭제',
  jsonb_build_object(
    'before', jsonb_build_object(
      'role_permissions', coalesce((select jsonb_agg(to_jsonb(r)) from deleted_role r), '[]'::jsonb),
      'member_permissions', coalesce((select jsonb_agg(to_jsonb(m)) from deleted_member m), '[]'::jsonb),
      'resource', (select to_jsonb(d) from deleted_menu d)
    ),
    'menu', jsonb_build_object('key', 'winningSetukDb', 'label', '위닝 세특 DB')
  )
where exists (select 1 from deleted_role)
   or exists (select 1 from deleted_member)
   or exists (select 1 from deleted_menu);

-- 3) 실행 후 확인 (읽기 전용): 세 조회 모두 0행이어야 한다
select key, group_title, label, sort_order, is_active from public.admin_resources where key = 'winningSetukDb';
select role_id, resource_key, level from public.admin_role_permissions where resource_key = 'winningSetukDb' order by role_id;
select * from public.admin_member_permissions where resource_key = 'winningSetukDb';

commit;

-- 실행 기록
-- 메뉴, 역할 권한, 구성원 권한, 접근 기록 순서의 행 수.
-- 2026-12-29 dev(gjowqdiopinhixfivnkx): 2회 실행. 두 번째 실행은 바뀐 행 0.
-- 2026-12-30 Winning prod(ykrpjcsubmbenfcnwlzd): 1회 실행, exit 0. 1, 1, 0, 0 에서 0, 0, 0, 1.
-- 2026-12-30 Schoolmentor prod(aalujumpwlnwlemnqrus): 1회 실행, exit 0. 1, 1, 0, 0 에서 0, 0, 0, 1.
