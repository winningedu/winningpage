-- admin_resources 에 「매출 결제관리 > 일일 정산」, 「월별 정산」 메뉴 행을 넣는다(REV-06, REV-07).
-- key 는 ADMIN_MENU_KEYS(shared/admin-permission/menu.ts)의 dailySettlement, monthlySettlement 와 같아야 한다. 정렬은 환불 처리 대장 바로 뒤다.
-- group_title 과 정렬 기준은 환불 처리 대장(refundLedger) 행의 값을 그대로 읽어 쓴다. 그 행이 없으면 넣지 않는다.
-- 대상 DB: dev gjowqdiopinhixfivnkx / Winning prod ykrpjcsubmbenfcnwlzd / Schoolmentor prod aalujumpwlnwlemnqrus
-- 멱등: admin_resources_pkey(key) 충돌이면 아무것도 바꾸지 않는다.

-- 1) 실행 전 확인 (읽기 전용)
select key, group_title, label, sort_order, is_active from public.admin_resources where key in ('refundLedger', 'dailySettlement', 'monthlySettlement') order by sort_order;

-- 2) 반영
insert into public.admin_resources (key, group_title, label, sort_order, is_active)
select v.key, r.group_title, v.label, r.sort_order + v.step, true
from public.admin_resources r
cross join (values ('dailySettlement', '일일 정산', 1), ('monthlySettlement', '월별 정산', 2)) as v (key, label, step)
where r.key = 'refundLedger'
on conflict (key) do nothing;

-- 3) 실행 후 확인 (읽기 전용): 두 행이 환불 처리 대장과 같은 group_title 로 있어야 한다
select key, group_title, label, sort_order, is_active from public.admin_resources where key in ('refundLedger', 'dailySettlement', 'monthlySettlement') order by sort_order;

-- 실행 기록
-- 2026-12-08 dev gjowqdiopinhixfivnkx: dailySettlement 766, monthlySettlement 767 두 행을 넣음.
-- 2026-12-09 Winning prod ykrpjcsubmbenfcnwlzd: 두 행 0개에서 dailySettlement 766, monthlySettlement 767 두 행을 넣음, 재실행해도 변화 없음.
-- 2026-12-09 Schoolmentor prod aalujumpwlnwlemnqrus: 두 행 0개에서 dailySettlement 766, monthlySettlement 767 두 행을 넣음, 재실행해도 변화 없음.
