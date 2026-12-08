-- admin_resources 에 「고객안내 관리 > 온라인문의」 메뉴 행을 넣는다(impl-plan.md 4절 관리자).
-- key 는 관리자 라우트 권한 admin({ permission: { key: "qnaPosts" } }) 과 ADMIN_MENU_KEYS(shared/admin-permission/menu.ts)의 qnaPosts 와 같아야 한다.
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 아직 실행하지 않았다. 소유자 승인이 필요하고, dev 에서 먼저 실행한다(supabase/data/README.md).
-- 역할 부여(admin_role_permissions)는 소유자가 한다.
-- 멱등: admin_resources_pkey(key) 충돌이면 아무것도 바꾸지 않는다.
insert into public.admin_resources (key, group_title, label, sort_order, is_active) values ('qnaPosts', '고객안내 관리', '온라인문의', 350, true) on conflict (key) do nothing;

-- 실행 기록
-- 2026-12-04 dev(gjowqdiopinhixfivnkx): admin_resources qnaPosts 0행 > 1행(온라인문의, 350). 다시 실행해도 변화 없음.
-- 2026-12-04 Winning prod(ykrpjcsubmbenfcnwlzd), Schoolmentor prod(aalujumpwlnwlemnqrus): admin_resources qnaPosts 0행 > 1행.
