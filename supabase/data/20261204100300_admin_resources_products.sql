-- admin_resources 에 「매출 결제관리 > 상품관리」 메뉴 행을 넣는다.
-- key 는 ADMIN_MENU_KEYS(shared/admin-permission/menu.ts)의 products 와 같아야 한다. 정렬은 쿠폰관리(770) 바로 앞이다.
-- group_title 은 쿠폰관리 행의 값을 그대로 읽어 쓴다(같은 묶음이어야 해서 글자를 다시 쓰지 않는다). 쿠폰관리 행이 없으면 넣지 않는다.
-- 대상 DB: dev gjowqdiopinhixfivnkx / Winning prod ykrpjcsubmbenfcnwlzd / Schoolmentor prod aalujumpwlnwlemnqrus
-- 멱등: admin_resources_pkey(key) 충돌이면 아무것도 바꾸지 않는다.

insert into public.admin_resources (key, group_title, label, sort_order, is_active)
select 'products', group_title, '상품관리', 769, true
from public.admin_resources
where key = 'coupons'
on conflict (key) do nothing;

-- 실행 기록
-- 2026-12-08 dev gjowqdiopinhixfivnkx: products 769 한 행을 넣음.
-- 2026-12-09 Winning prod ykrpjcsubmbenfcnwlzd: 행 0개에서 products 769 한 행을 넣음, 재실행해도 변화 없음.
-- 2026-12-09 Schoolmentor prod aalujumpwlnwlemnqrus: 행 0개에서 products 769 한 행을 넣음, 재실행해도 변화 없음.
