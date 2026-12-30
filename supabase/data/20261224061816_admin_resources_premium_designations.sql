-- admin_resources 에 서비스 관리 프리미엄 묶음의 「프리미엄 회원 지정」 메뉴 행을 넣는다.
-- key 는 관리자 라우트 권한 admin({ permission: { key: "premiumDesignations" } }) 과
-- ADMIN_MENU_KEYS(shared/admin-permission/menu.ts)의 premiumDesignations 와 같아야 한다.
-- group_title 과 정렬 기준은 프리미엄 상담 신청 내역(premiumConsults) 행의 값을 그대로 읽어 쓴다. 그 행이 없으면 넣지 않는다.
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 실행 전에 아래 app.approver_email 을 실행을 승인한 소유자의 이메일로 바꾼다. 바꾸지 않으면 실패한다.
-- 역할에는 권한을 주지 않는다. 권한은 최고 관리자가 화면에서 부여한다.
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
select key, group_title, label, sort_order, is_active from public.admin_resources where key in ('premiumConsults', 'premiumDesignations') order by sort_order;

-- 2) 반영과 접근 기록
with inserted as (
  insert into public.admin_resources (key, group_title, label, sort_order, is_active)
  select 'premiumDesignations', r.group_title, '프리미엄 회원 지정', r.sort_order + 1, true
  from public.admin_resources r
  where r.key = 'premiumConsults'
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
  '20261224061816_admin_resources_premium_designations.sql: 프리미엄 회원 지정 메뉴 추가',
  jsonb_build_object('before', '[]'::jsonb, 'after', jsonb_agg(to_jsonb(i)))
from inserted i
having count(*) > 0;

-- 3) 실행 후 확인 (읽기 전용): premiumDesignations 가 premiumConsults 와 같은 group_title 로 있어야 한다
select key, group_title, label, sort_order, is_active from public.admin_resources where key in ('premiumConsults', 'premiumDesignations') order by sort_order;

commit;

-- 실행 기록
-- 2026-12-26 dev(gjowqdiopinhixfivnkx): 실행함. 다시 실행해도 바뀐 행 0.
-- 2026-12-30 Winning prod(ykrpjcsubmbenfcnwlzd): 2회 실행, 모두 exit 0. 메뉴 0행에서 1행, 접근 기록 0행에서 1행. 두 번째 실행은 바뀐 행 0.
-- 2026-12-30 Schoolmentor prod(aalujumpwlnwlemnqrus): 2회 실행, 모두 exit 0. 메뉴 0행에서 1행, 접근 기록 0행에서 1행. 두 번째 실행은 바뀐 행 0.
