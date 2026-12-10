-- 일일 정산과 월별 정산의 날짜, 달, 마감 상태를 자르는 플랫폼 시간대(REV-06, REV-07, 소유자 결정 2026-12-07).
--   api/_routes/admin/settlements.ts 가 app_settings.settlement_time_zone 을 읽어 fn_settlement_days, fn_close_settlement 에 넘긴다.
--   행이 없으면 정산 화면과 마감은 SETTLEMENT_TIME_ZONE_MISSING 으로 실패한다(기본값 없음).
-- 대상 DB: dev gjowqdiopinhixfivnkx / Winning prod ykrpjcsubmbenfcnwlzd / Schoolmentor prod aalujumpwlnwlemnqrus
-- 멱등: 행이 없으면 넣고, 값이 다르면 맞추고, 같으면 바뀌는 행이 없다.

-- 1) 실행 전 확인 (읽기 전용): 행이 없으면 0행
select key, value, jsonb_typeof(value) as value_type from public.app_settings where key = 'settlement_time_zone';

-- 2) 반영
insert into public.app_settings (key, value)
values ('settlement_time_zone', '"Asia/Seoul"'::jsonb) -- tz-literal-ok: 시간대 값을 넣는 데이터 SQL 이다(코드는 이름을 모른다)
on conflict (key) do update set value = excluded.value, updated_at = now()
  where public.app_settings.value is distinct from excluded.value;

-- 3) 실행 후 확인 (읽기 전용): 1행이고 value 가 IANA 시간대 이름 문자열이어야 한다
select key, value, jsonb_typeof(value) as value_type from public.app_settings where key = 'settlement_time_zone';

-- 실행 기록
-- 2026-12-08 dev gjowqdiopinhixfivnkx: 행 0개에서 "Asia/Seoul" 1행을 넣음.
-- 2026-12-09 Winning prod ykrpjcsubmbenfcnwlzd: 행 0개에서 "Asia/Seoul" 1행을 넣음, 재실행해도 updated_at 그대로.
-- 2026-12-09 Schoolmentor prod aalujumpwlnwlemnqrus: 행 0개에서 "Asia/Seoul" 1행을 넣음, 재실행해도 updated_at 그대로.
