-- 프리미엄 회원과 컨설턴트가 속할 기관 "위닝에듀 프리미엄"을 닫힌 상태로 만든다.
-- 닫힌 상태: 종류(product_kind)는 기본값 "일반"이고 서비스 설정 행이 없다(행이 없으면 제공하지 않는 서비스).
-- 이 상태에서는 회원을 지정할 수 없어 지정 알림톡이 나가지 않는다. 20270101034500_premiumschool_open.sql 이 이 빈 기관을 지우고 "프리미엄스쿨"의 이름을 "위닝에듀 프리미엄"으로 바꾼다.
-- 지역, 유형, 등급은 위닝이 만든 기관 "프리미엄스쿨"과 같은 값이다. 계약일은 비운다(기간은 회원 지정마다 정한다).
-- 대상 DB: Winning prod ykrpjcsubmbenfcnwlzd 만. dev 에는 시연용 기관이 따로 있고, 스쿨멘토는 프리미엄을 쓰지 않는다.
-- 소속 코드는 fn_create_tenant 와 같은 함수로 만든다. 코드가 겹치면 전체가 실패하므로 다시 실행한다.
-- 멱등: 같은 이름의 기관이 있으면 아무것도 넣지 않는다.

begin;

insert into public.tenants (code, name, region, org_type, tier, time_zone, school_year)
select public.fn_generate_tenant_code(), '위닝에듀 프리미엄', '기타', '기타', 'S', 'Asia/Seoul',
       public.fn_school_year(now(), 'Asia/Seoul')
where not exists (select 1 from public.tenants t where t.name = '위닝에듀 프리미엄');

commit;

-- 실행 기록
-- 2026-12-30 dev(gjowqdiopinhixfivnkx): 아래 여는 파일과 함께 rollback 으로만 확인. 남긴 행 없음.
-- 2026-12-30 Winning prod(ykrpjcsubmbenfcnwlzd): 2회 실행, 모두 exit 0. 기관 7곳에서 8곳, 종류 "일반", 켜진 서비스 0개. 두 번째 실행은 바뀐 행 0.
