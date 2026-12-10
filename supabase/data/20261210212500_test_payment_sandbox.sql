-- 목적: 테스트 결제 격리(마이그레이션 20261210212500_test_payment_sandbox.sql)의 데이터 쪽.
--   1) 설정 행 test_payments_sandbox 를 꺼짐(false)으로 만든다. 켜는 것은 이 파일이 아니라 소유자 승인 뒤 별도 실행이다.
--   2) 이미 들어온 테스트 결제 주문에 is_test_payment 표시를 한다. 토스 공용 테스트 상점 아이디(mId = tvivarepublica)가
--      raw 최상위에 저장돼 있다(confirm-payment 와 toss-webhook 모두 토스 응답을 그대로 raw 에 쓴다).
-- 대상 DB: 마이그레이션이 먼저 적용된 dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 자연 키: app_settings.key, orders.raw ->> 'mId'.
-- 멱등: 설정 행은 있으면 건드리지 않고(on conflict do nothing), 표시는 아직 표시되지 않은 행에만 쓴다.
-- 승인: 소유자 결정 2026-12-10, 2026-12-11(테스트 결제는 이용권도 매출도 만들지 않는다). 실행은 소유자 승인 뒤.

-- 1) 실행 전 확인 (읽기 전용)
select
  (select count(*) from public.app_settings where key = 'test_payments_sandbox') as setting_rows,
  (select count(*) from public.orders where raw ->> 'mId' = 'tvivarepublica') as test_mid_orders,
  (select count(*) from public.orders where is_test_payment) as flagged_orders;

-- 2) 반영
insert into public.app_settings (key, value) values ('test_payments_sandbox', 'false'::jsonb)
on conflict (key) do nothing;

update public.orders
   set is_test_payment = true
 where raw ->> 'mId' = 'tvivarepublica'
   and not is_test_payment;

-- 3) 실행 후 확인 (읽기 전용)
select
  (select value::text from public.app_settings where key = 'test_payments_sandbox') as setting_value,
  (select count(*) from public.orders where raw ->> 'mId' = 'tvivarepublica' and not is_test_payment) as unflagged_test_mid_orders,
  (select count(*) from public.orders where is_test_payment) as flagged_orders;

-- 실행 기록
-- 2026-12-11 Schoolmentor prod aalujumpwlnwlemnqrus: 실행 전 setting_rows 0, test_mid_orders 3.
--   소유자 승인으로 이 파일과 켜기(update public.app_settings set value = 'true'::jsonb where key = 'test_payments_sandbox')를
--   한 트랜잭션으로 실행. 실행 후 확인은 켜기 전에 돌아 setting_value "false", unflagged_test_mid_orders 0, flagged_orders 3.
--   커밋 뒤 읽기 전용 재확인: setting_value true, flagged_orders 3(그중 paid 2). 다시 실행은 하지 않았다.
-- dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd: 실행하지 않음. 설정 행이 없어 격리는 꺼진 상태다.
