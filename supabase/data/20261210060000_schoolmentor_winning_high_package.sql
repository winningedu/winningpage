-- 스쿨멘토 토스 카드사 심사용 소속기관 한정 패키지 상품.
-- 대상 DB: Schoolmentor prod(aalujumpwlnwlemnqrus) 전용. dev 에는 위닝고등학교 소속기관이 없어 실행하지 않는다.
-- 근거: 위닝 12/09 슬랙, 패키지 상품 1개, 소속기관별 금액, 상품명 "OOO용 서비스 패키지", 금액 9,900원.
-- 구성은 dev 의 busan-9900(9,900원, 1개월) 항목 6개를 그대로 따른다. 기간과 횟수는 위닝 미정이라 관리자 화면에서 바꿀 수 있다.
-- 심사 계정 qa-student-g1 의 생년월일이 비어 있으면 학생 본인 결제가 막혀 2010-03-01 로 채운다(비어 있을 때만).
-- 멱등: slug 와 (product_id, program_key) 기준 where not exists, 생년월일은 null 일 때만 갱신.

begin;

insert into public.products (
  slug, service_key, service_name, service_desc, service_sort_order, sort_order,
  name, list_price, price, is_active, is_orderable, tenant_id
)
select
  'winning-high-package',
  'special',
  '위닝고등학교 서비스 패키지',
  '위닝고등학교 소속 회원 전용 패키지입니다. 학습진단 1회, 목표관리 1개월, 성장설계 1회, 수행평가 2회, 심화탐구 2회, 자기평가 2회를 한 번의 결제로 이용할 수 있습니다.',
  -1,
  99,
  '위닝고등학교용 서비스 패키지',
  9900,
  9900,
  true,
  true,
  t.id
from public.tenants t
where t.name = '위닝고등학교'
  and not exists (select 1 from public.products where slug = 'winning-high-package');

insert into public.bundle_items (product_id, program_key, duration_months, session_quota, validity_days, list_price)
select p.id, v.program_key, v.duration_months, v.session_quota, v.validity_days, v.list_price
from public.products p
cross join (values
  ('diagnose', null::int, 1, 30, 10000),
  ('target', 1, null::int, null::int, 25000),
  ('suhaeng', 1, 2, null::int, 5000),
  ('growth', null::int, 1, 30, 18000),
  ('inquiry', 1, 2, null::int, 5000),
  ('selfeval', 1, 2, null::int, 7500)
) as v(program_key, duration_months, session_quota, validity_days, list_price)
where p.slug = 'winning-high-package'
  and not exists (
    select 1 from public.bundle_items b
    where b.product_id = p.id and b.program_key = v.program_key
  );

update public.profiles
set birth_date = date '2010-03-01'
where email = 'qa-student-g1@schoolmentor.test'
  and birth_date is null;

commit;

-- 실행 기록
-- 2026-12-10 Schoolmentor prod(aalujumpwlnwlemnqrus)
--   실행 전: products 19, bundle_items 0, winning-high-package 0, qa-student-g1 birth_date null
--   실행 후: products 20, bundle_items 6, winning-high-package 1, qa-student-g1 birth_date 2010-03-01
--   재실행: 변화 없음(products 20, bundle_items 6)
-- dev(gjowqdiopinhixfivnkx): 위닝고등학교 소속기관이 없어 실행하지 않음.
