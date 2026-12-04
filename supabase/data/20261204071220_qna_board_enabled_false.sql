-- 온라인문의 게시판 출시 스위치를 꺼 둔다(impl-plan.md Q2, 결정 28). 운영 두 곳은 꺼진 채로 배포한다.
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 아직 실행하지 않았다. 소유자 승인이 필요하고, dev 에서 먼저 실행한다(supabase/data/README.md).
-- 값은 boolean jsonb 다. 서버는 값이 없거나 boolean 이 아니면 닫힌 것으로 본다(403 qna_board_closed).
-- 멱등: 행이 이미 있으면 값을 바꾸지 않는다(켜 둔 값을 되돌리지 않는다). 켤 때는 _qna_board_enabled_true.sql 을 쓴다.
insert into public.app_settings (key, value) values ('qna_board_enabled', 'false'::jsonb) on conflict (key) do nothing;

-- 실행 기록
-- 2026-12-04 dev(gjowqdiopinhixfivnkx): app_settings qna_board_enabled 없음 > false. 다시 실행해도 변화 없음.
-- 2026-12-04 Winning prod(ykrpjcsubmbenfcnwlzd), Schoolmentor prod(aalujumpwlnwlemnqrus): 실행 안 함. 사용자 지시로 같은 날 바로 켜서(true 파일) 이 단계를 건너뛰었다.
