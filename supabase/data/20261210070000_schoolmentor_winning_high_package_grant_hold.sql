-- 위닝고등학교용 서비스 패키지(winning-high-package)의 이용권 지급을 멈춘다.
--
-- 이유: 스쿨멘토는 토스 카드사 심사 중이라 운영도 테스트 키로 결제한다.
-- 테스트 결제가 실제 이용권을 주지 않도록, 실제 결제(라이브 키)를 붙이기 전까지
-- 구성(bundle_items) 6행을 비운다. 상품 행은 그대로라 서비스제공 카드, 가격,
-- 결제창은 그대로 뜬다. fn_grant_program_access_for_order 는 구성 행도
-- program_key 도 없는 라인을 no_program_key_mapping 으로 건너뛰고 ok=true,
-- granted=[] 를 돌려주며, 결제완료 화면은 이를 이용할 프로그램이 없는 상품으로 보인다.
--
-- 되돌리기: 라이브 키로 바꾼 뒤 20261210060000_schoolmentor_winning_high_package.sql 을
-- 다시 실행하면 구성 6행이 다시 들어간다(행이 없을 때만 넣는 멱등 SQL).
-- 그 전에 들어온 테스트 주문은 이용권 없이 남는다.
--
-- 실행 대상: Schoolmentor prod 만. dev 에는 이 상품이 없다.

begin;

delete from public.bundle_items bi
 using public.products p
 where bi.product_id = p.id
   and p.slug = 'winning-high-package';

commit;

-- 실행 기록
-- 2026-12-10 Schoolmentor prod(aalujumpwlnwlemnqrus): 실행 전 구성 6행, 이 상품 주문 0건,
--   부여 0건. 실행 뒤 구성 0행. 다시 실행해도 변화 없음. 상품 행은 is_active=true,
--   is_orderable=true, price=9900 그대로.
-- dev: 실행하지 않음(이 상품 없음).
