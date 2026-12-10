-- 스쿨멘토 결제 화면의 구매 전 확인사항(refund_notice)을 스쿨멘토 약관 본문으로 켠다.
--
-- 이유: 결제 화면은 refund_notice, payment_terms, payment_consent 3종이 모두 켜져 있어야
-- 동의 체크를 받는다(useTermsDocs, StudentCheckout). Schoolmentor prod 의 refund_notice v1 은
-- 꺼져 있어 체크가 눌리지 않고 결제창이 열리지 않았다. v1 본문은 위닝 약관 조항
-- (제33조의1, 제33조의2, 제33조의3)을 인용해 스쿨멘토 약관 V2 와 맞지 않으므로 다시 켜지 않는다.
--
-- 내용: 스쿨멘토 서비스 이용약관 V2(service_fulltext v7)의 제32조(청약철회)부터
-- 제33조(개인 전환 이용시 환불 규정) 끝까지, 제34조 앞에서 자른 원문 그대로를 v2 로 넣는다.
-- 본문을 이 파일에 옮겨 적지 않고 DB 의 v7 에서 잘라 쓴다(문서 글자 그대로 유지).
-- audience, is_required, sort_order, title 은 v1 과 같다. v1 은 꺼진 채로 둔다.
--
-- 근거: 소유자 승인(2026-12-10), 11/26 결정 "고객이 쓴 V2 문서 그대로 반영, 사이트가 문서를 따른다".
--
-- 대상 DB: Schoolmentor prod (aalujumpwlnwlemnqrus) 만. dev 와 Winning prod 는 위닝 문안을 쓰므로
--   실행하지 않는다(README 의 "dev 먼저" 단계를 건너뛴다). 아래 가드가 다른 DB 에서 멈춘다.
--
-- 멱등: (code, version) = ('refund_notice', 'v2') 가 없을 때만 넣는다. 재실행 시 0행.

begin;

-- 0. 대상 DB 가드(20261126015849_schoolmentor_terms_v2.sql 과 같은 가드).
do $$
begin
  if not exists (
    select 1 from public.page_contents
     where slug = 'company-intro' and menu_label = '공지-회사소개'
  ) then
    raise exception 'Schoolmentor prod 전용 파일입니다. 대상 DB가 맞는지 확인하세요 (company-intro menu_label 이 공지-회사소개 가 아님).';
  end if;
end $$;

-- 1. 원문 조항 위치 가드. 표지 문구가 없거나 순서가 다르면 멈춘다.
do $$
declare
  v_content text;
begin
  select content into v_content
    from public.terms
   where code = 'service_fulltext' and version = 'v7';
  if v_content is null
     or strpos(v_content, '제32조 (청약철회)') = 0
     or strpos(v_content, '제34조 (과오금의 환급)') <= strpos(v_content, '제32조 (청약철회)') then
    raise exception 'service_fulltext v7 에서 제32조, 제34조 표지를 찾지 못했습니다.';
  end if;
end $$;

-- 2. v2 넣기. 켜진 refund_notice 가 있으면 terms_active_code_key 가 막는다(의도한 동작).
insert into public.terms
  (code, version, audience, title, route, content, is_required, profile_column,
   effective_from, is_active, sort_order)
select 'refund_notice', 'v2', v1.audience, v1.title, v1.route,
       btrim(substr(f.content,
                    strpos(f.content, '제32조 (청약철회)'),
                    strpos(f.content, '제34조 (과오금의 환급)') - strpos(f.content, '제32조 (청약철회)')),
             E' \n'),
       v1.is_required, v1.profile_column, f.effective_from, true, v1.sort_order
  from public.terms f
  join public.terms v1 on v1.code = 'refund_notice' and v1.version = 'v1'
 where f.code = 'service_fulltext' and f.version = 'v7'
   and not exists (
     select 1 from public.terms t where t.code = 'refund_notice' and t.version = 'v2'
   );

commit;

-- 실행 전후 조회:
--   select code, version, is_active, title, effective_from, length(content) as len,
--          left(content, 20) as head, right(content, 40) as tail
--     from public.terms where code = 'refund_notice' order by version;
--
-- 실행 기록
-- 2026-12-10 Schoolmentor prod(aalujumpwlnwlemnqrus): 실행 전 refund_notice v1(is_active=false, 7236자) 1행.
--   실행 뒤 v2(is_active=true, 1738자, 제32조로 시작해 제33조 제9항으로 끝남) 추가. 다시 실행해도 변화 없음.
-- dev, Winning prod: 실행하지 않음(위닝 문안 v1 이 켜져 있음).
