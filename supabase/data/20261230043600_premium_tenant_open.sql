-- 기관 "위닝에듀 프리미엄"을 연다: 종류를 "프리미엄"으로 바꾸고 서비스 6개를 켠다.
-- vip.winningedu.com 을 연 다음에 실행한다. 먼저 실행하면 회원 지정이 되고, 지정 알림톡의 버튼이 아직 열리지 않은 주소로 간다.
-- product_kind 는 관리자 화면에서 바꿀 수 없어(fn_tenants_lock_code) SQL 로 넣는다.
-- 대상 DB: Winning prod ykrpjcsubmbenfcnwlzd 만.
-- 멱등: 이미 "프리미엄"이고 서비스 행이 있으면 아무것도 바꾸지 않는다. 관리자가 서비스를 꺼 두었으면 다시 켜지 않는다.

begin;

update public.tenants
set product_kind = '프리미엄'
where name = '위닝에듀 프리미엄' and product_kind <> '프리미엄';

insert into public.tenant_service_settings (tenant_id, program_key, enabled)
select t.id, k.program_key, true
from public.tenants t
cross join unnest(array['diagnose', 'target', 'growth', 'suhaeng', 'inquiry', 'selfeval']) as k(program_key)
where t.name = '위닝에듀 프리미엄'
on conflict (tenant_id, program_key) do nothing;

commit;

-- 실행 기록: 아직 실행하지 않았다. dev(gjowqdiopinhixfivnkx)에서 rollback 으로만 확인했다(종류 "프리미엄", 켜진 서비스 6개).
