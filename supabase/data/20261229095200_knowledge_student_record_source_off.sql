-- 수행평가 주제 예시 가운데 출처에 "선배 생기부 PDF"가 적힌 1건을 AI가 쓰지 않게 끈다(is_active = false).
-- 위닝 요청(2026-12-29): 생활기록부는 상업적으로 쓰지 않고, 그런 내용이 있으면 뺀다.
-- 검색 함수 match_winning_suhaeng_* 와 키워드 검색은 is_active = true 인 행만 읽는다.
-- 대상 DB: dev, Winning prod, Schoolmentor prod.
-- 멱등: 이미 꺼진 행은 바꾸지 않는다. 되돌릴 때는 같은 행의 is_active 를 true 로 바꾼다.

begin;

update public.winning_assessment_knowledge_items
set is_active = false,
    updated_at = now()
where knowledge_type = 'topic_pattern'
  and source = '선배 생기부 PDF / 내부 우수사례'
  and is_active is distinct from false;

do $$
declare
  v_on int;
  v_all int;
begin
  select count(*) filter (where is_active is distinct from false), count(*)
    into v_on, v_all
  from public.winning_assessment_knowledge_items
  where source ~ '생기부|생활기록부|학생부';
  if v_on <> 0 or v_all <> 1 then
    raise exception '생활기록부 출처 행이 예상과 다르다: 켜짐 %, 전체 %', v_on, v_all;
  end if;
end
$$;

commit;

-- 실행 기록
-- 2026-12-29 dev(gjowqdiopinhixfivnkx): 2회 실행, 모두 exit 0. 켜진 행 17 에서 16, 출처에 생기부가 적힌 켜진 행 1 에서 0. 두 번째 실행은 바뀐 행 0.
-- 2026-12-29 Winning prod(ykrpjcsubmbenfcnwlzd): 2회 실행, 모두 exit 0. 켜진 행 17 에서 16, 출처에 생기부가 적힌 켜진 행 1 에서 0. 두 번째 실행은 바뀐 행 0.
-- 2026-12-29 Schoolmentor prod(aalujumpwlnwlemnqrus): 2회 실행, 모두 exit 0. 켜진 행 17 에서 16, 출처에 생기부가 적힌 켜진 행 1 에서 0. 두 번째 실행은 바뀐 행 0.
