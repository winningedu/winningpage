-- 핵심 서비스 카드의 노출 대상을 tenant_id 에서 tenant_ids 로 옮긴다.
-- 대상 DB: dev, Winning prod, Schoolmentor prod. 마이그레이션 20261224073222 뒤에 실행한다.
-- 다시 실행하면 0행이다.

update public.program_categories
   set tenant_ids = array[tenant_id]
 where tenant_id is not null and tenant_ids is null;

-- 실행 기록
-- 2026-12-24, 승인: 소유자
-- dev gjowqdiopinhixfivnkx: 1회 실행, exit 0. 카드 9행, 옮길 행 0. 실행 후 값 같음(바뀐 행 0).
-- Winning prod ykrpjcsubmbenfcnwlzd: 카드 12행, 실행 전 옮길 행 1("나의 대학찾기", 프리미엄스쿨). 실행 후 옮길 행 0, 노출 대상과 순서 같음. 다시 실행: 변경 없음.
-- Schoolmentor prod aalujumpwlnwlemnqrus: 카드 12행, 옮길 행 0이라 실행하지 않음.
