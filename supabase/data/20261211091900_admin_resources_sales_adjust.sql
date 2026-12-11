-- admin_resources 에 매출 결제관리 그룹의 「매출조정/매출취소」 메뉴 행을 넣는다(REV-05).
-- key 는 관리자 라우트 권한 admin({ permission: { key: "salesAdjust" } }), fn_admin_can('salesAdjust', 'edit'),
-- ADMIN_MENU_KEYS(shared/admin-permission/menu.ts)의 salesAdjust 와 같아야 한다.
-- group_title 과 정렬 기준은 매출/환불 관리(revenue) 행의 값을 그대로 읽어 쓴다. 그 행이 없으면 넣지 않는다.
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 이 파일은 마이그레이션 20261211091824_sales_adjust_permission_key.sql 이 적용되는 배포와 같이 실행한다.
-- 아직 실행하지 않았다. 소유자 승인이 필요하고, dev 에서 먼저 실행한다(supabase/data/README.md).
-- 실행 전에 아래 app.approver_email 을 실행을 승인한 소유자의 이메일로 바꾼다. 바꾸지 않으면 실패한다.
-- 역할 부여(admin_role_permissions)는 소유자가 한다.
-- 멱등: admin_resources_pkey(key) 충돌이면 아무것도 바꾸지 않고 접근 기록도 남기지 않는다.

begin;

set local app.approver_email = '';

do $$
begin
  if current_setting('app.approver_email') not like '%@%' then
    raise exception 'app.approver_email 에 승인한 소유자의 이메일을 적는다';
  end if;
end $$;

-- 1) 실행 전 확인 (읽기 전용)
select key, group_title, label, sort_order, is_active from public.admin_resources where key in ('revenue', 'salesAdjust') order by sort_order;

-- 2) 반영과 접근 기록
with inserted as (
  insert into public.admin_resources (key, group_title, label, sort_order, is_active)
  select 'salesAdjust', r.group_title, '매출조정/매출취소', r.sort_order + 1, true
  from public.admin_resources r
  where r.key = 'revenue'
  on conflict (key) do nothing
  returning key, group_title, label, sort_order, is_active
)
insert into public.admin_access_logs (actor_kind, actor_email, profile_id, action, resource_key, reason, meta)
select
  'hq',
  current_setting('app.approver_email'),
  (select p.id from public.profiles p where p.email = current_setting('app.approver_email') limit 1),
  'settings_change',
  'adminRoles',
  '20261211091900_admin_resources_sales_adjust.sql: 매출조정/매출취소 메뉴 추가(REV-05)',
  jsonb_build_object('before', '[]'::jsonb, 'after', jsonb_agg(to_jsonb(i)))
from inserted i
having count(*) > 0;

-- 3) 실행 후 확인 (읽기 전용): salesAdjust 가 revenue 와 같은 group_title 로 있어야 한다
select key, group_title, label, sort_order, is_active from public.admin_resources where key in ('revenue', 'salesAdjust') order by sort_order;

commit;
