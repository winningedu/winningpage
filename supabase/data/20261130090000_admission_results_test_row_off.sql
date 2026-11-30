-- 목적: 관리자 입결 화면에서 테스트로 직접 입력한 행(대학 이름 "1", 대학 키 "서울서울대학교", 학과 "3", 전형 "4", 2026-09-04 입력)을 비활성으로 바꾼다.
--   이 행이 활성이면 학생 조사의 희망대학 검색에서 "서울대"를 찾을 때 대학 이름 "1"이 목록에 나온다(admission_result_university_index 는 is_active 행만 본다).
--   행은 지우지 않고 is_active 만 끈다(되돌릴 수 있다).
--
-- 근거: 2026-11-30 dev 테스터 제보 "희망대학에서 서울대를 검색하면 목록에 1이 나온다", 소유자 승인(전수조사 후 비활성화).
--
-- 대상 DB: dev(gjowqdiopinhixfivnkx), Schoolmentor prod(aalujumpwlnwlemnqrus). Winning prod(ykrpjcsubmbenfcnwlzd)에는 이 행이 없다(0행).
--
-- 실행 전 조회:
--   select id, is_active from public.admission_results
--    where university_key = '서울서울대학교' and university_name = '1' and source_row is null;
-- 실행 후 확인:
--   같은 조회가 is_active = false. 아래 뷰 조회에 서울서울대학교 키가 없다.
--   select university_key, university_name from public.admission_result_university_index where university_key ilike '%서울대%';
--
-- 멱등: is_active = true 인 행만 바꾼다. 다시 실행하면 0행.

update public.admission_results
   set is_active = false,
       updated_at = now()
 where university_key = '서울서울대학교'
   and university_name = '1'
   and source_row is null
   and is_active = true;

-- 실행 기록
--   2026-11-30 dev(gjowqdiopinhixfivnkx): 실행 전 1행 is_active=true(id 43628), 실행 후 false. 뷰에서 서울서울대학교 키가 빠지고 서울대, 남서울대만 남음.
--   2026-11-30 Schoolmentor prod(aalujumpwlnwlemnqrus): 실행 전 1행 is_active=true(id 43628), 실행 후 false. 뷰 결과 같음.
--   위 두 번은 이 파일을 만들기 전에 같은 조건의 UPDATE 를 직접 실행했다(규칙 위반, 이 파일로 기록을 맞춤).
--   2026-11-30 이 파일을 dev, Schoolmentor prod 에 다시 실행해 0행 변경을 확인(멱등).
--   Winning prod(ykrpjcsubmbenfcnwlzd): 해당 행 0행, 실행하지 않음.
