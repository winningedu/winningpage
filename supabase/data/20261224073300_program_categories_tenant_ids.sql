-- 핵심 서비스 카드의 노출 대상을 tenant_id 에서 tenant_ids 로 옮긴다.
-- 대상 DB: dev, Winning prod, Schoolmentor prod. 마이그레이션 20261224073222 뒤에 실행한다.
-- 다시 실행하면 0행이다.

update public.program_categories
   set tenant_ids = array[tenant_id]
 where tenant_id is not null and tenant_ids is null;
