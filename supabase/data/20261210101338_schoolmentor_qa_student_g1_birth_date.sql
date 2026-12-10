-- 목적: 스쿨멘토 운영 QA 학생 qa-student-g1@schoolmentor.test 의 생년월일을 2008-03-01 로 바꿔,
--   학생 본인 결제(fn_student_can_pay_alone, 만 14세 이상)를 운영에서 확인할 수 있게 한다.
-- 대상 DB: Schoolmentor prod aalujumpwlnwlemnqrus. dev gjowqdiopinhixfivnkx 에는 이 계정이 없어 0행이다.
-- 자연 키: auth.users.email.
-- 멱등: birth_date 가 이미 2008-03-01 이면 조건에 걸리지 않아 다시 실행해도 바뀌는 행이 없다.
-- 트리거: fn_profiles_lock_identity_fields 는 authenticated 이면서 관리자가 아닌 세션만 막는다.
--   이 파일은 service role 또는 psql 로 실행하므로 트리거를 끄지 않는다.
-- 승인: 소유자 승인 2026-12-10

-- 1) 실행 전 확인 (읽기 전용)
select u.email, p.birth_date
  from public.profiles p
  join auth.users u on u.id = p.id
 where u.email = 'qa-student-g1@schoolmentor.test';

-- 2) 반영
update public.profiles p
   set birth_date = date '2008-03-01'
  from auth.users u
 where u.id = p.id
   and u.email = 'qa-student-g1@schoolmentor.test'
   and p.birth_date is distinct from date '2008-03-01';

-- 3) 실행 후 확인 (읽기 전용)
select u.email, p.birth_date
  from public.profiles p
  join auth.users u on u.id = p.id
 where u.email = 'qa-student-g1@schoolmentor.test';

-- 실행 기록
-- 2026-12-10 dev gjowqdiopinhixfivnkx: 실행 전 0행(계정 없음), 실행 후 0행, 다시 실행 0행.
-- 2026-12-10 Schoolmentor prod aalujumpwlnwlemnqrus: 실행 전 1행 birth_date 2010-03-01, 실행 후 1행 2008-03-01,
--   다시 실행 전 남은 대상 0행(birth_date is distinct from 2008-03-01 조건 count 0), 다시 실행 후 2008-03-01 그대로.
