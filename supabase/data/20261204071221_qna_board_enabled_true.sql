-- 온라인문의 게시판 출시 스위치를 켠다(impl-plan.md Q2, 결정 28).
-- 대상 DB: dev gjowqdiopinhixfivnkx(E2E 전에 먼저), Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus(출시일).
-- 아직 실행하지 않았다. 운영 두 곳은 출시일에 소유자 확인 뒤 실행한다(약관 공지 7일, 알림톡 env, 버킷과 메뉴 data SQL 먼저).
-- 멱등: 행이 없으면 넣고, 있으면 true 로 맞춘다. 다시 실행해도 변경이 없다.
insert into public.app_settings (key, value) values ('qna_board_enabled', 'true'::jsonb) on conflict (key) do update set value = excluded.value;

-- 실행 기록
-- 2026-12-04 dev(gjowqdiopinhixfivnkx): app_settings qna_board_enabled false > true. 다시 실행해도 변화 없음.
-- 2026-12-04 Winning prod(ykrpjcsubmbenfcnwlzd), Schoolmentor prod(aalujumpwlnwlemnqrus): qna_board_enabled 행 없음 > true. 사용자 지시로 출시.
