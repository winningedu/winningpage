-- 목적: 14세 미만 학생의 생년월일과 성별에 법정대리인(보호자) PASS 값이 덮어써진 행을 비운다.
--   예전 complete_signup_profile 이 학생 본인의 값 대신 보호자 본인인증(identity_verifications, purpose 'under14_guardian')의
--   birth_date 와 gender 를 profiles 에 넣었다. 비워 두면 fn_student_can_pay_alone 이 닫힌 채로 실패하고(결제 불가),
--   학생이 마이페이지에서 생년월일을 한 번 다시 입력한다.
-- 대상: profiles.member_type = 'student' 이고 profiles.birth_date 가 본인(user_id = profiles.id)의
--   status 'verified', purpose 'under14_guardian' 인 identity_verifications 행의 birth_date 와 같은 행.
-- 대상 DB: dev gjowqdiopinhixfivnkx / Winning prod ykrpjcsubmbenfcnwlzd / Schoolmentor prod aalujumpwlnwlemnqrus
-- 예상 행 수(읽기 전용 조회, 2026-12-09): Winning prod 2행, dev 0행, Schoolmentor prod 0행.
-- 멱등: birth_date 가 비워진 행은 조건에 걸리지 않아 다시 실행해도 바뀌는 행이 없다.
-- 트리거: fn_profiles_lock_identity_fields 는 authenticated 이면서 관리자가 아닌 세션만 막는다.
--   이 파일은 service role 또는 psql 로 실행하므로 트리거를 끄지 않는다.
-- 승인: 소유자 승인 2026-12-10

-- 1) 실행 전 확인 (읽기 전용): 예상 행 수만큼 나와야 한다
select p.id, p.birth_date, p.gender
  from public.profiles p
 where p.member_type = 'student'
   and p.birth_date is not null
   and exists (
     select 1
       from public.identity_verifications iv
      where iv.user_id = p.id
        and iv.status = 'verified'
        and iv.purpose = 'under14_guardian'
        and iv.birth_date = p.birth_date
   );

-- 2) 반영
update public.profiles p
   set birth_date = null,
       gender = null
 where p.member_type = 'student'
   and p.birth_date is not null
   and exists (
     select 1
       from public.identity_verifications iv
      where iv.user_id = p.id
        and iv.status = 'verified'
        and iv.purpose = 'under14_guardian'
        and iv.birth_date = p.birth_date
   );

-- 3) 실행 후 확인 (읽기 전용): 0행이어야 한다
select p.id, p.birth_date, p.gender
  from public.profiles p
 where p.member_type = 'student'
   and p.birth_date is not null
   and exists (
     select 1
       from public.identity_verifications iv
      where iv.user_id = p.id
        and iv.status = 'verified'
        and iv.purpose = 'under14_guardian'
        and iv.birth_date = p.birth_date
   );

-- 실행 기록
-- 2026-12-10 소유자 승인 후 실행 (supabase db query --linked -f)
-- dev gjowqdiopinhixfivnkx: 실행 전 0행, 반영 0행, 재실행 0행, 실행 후 대상 0행
-- Winning prod ykrpjcsubmbenfcnwlzd: 실행 전 2행, 반영 2행, 재실행 0행, 실행 후 대상 0행
--   대상 profiles.id: d81fcd8c-2763-4a3d-8136-0cd9be80a6be, 70f4e477-8133-4a94-bda9-c9244dc8bf9e (birth_date, gender 모두 null 확인)
--   실행 전 birth_date 와 gender 는 법정대리인 개인정보라 저장소에 남기지 않는다. 같은 값은 각 학생의 identity_verifications(purpose 'under14_guardian') 행에 그대로 있다.
-- Schoolmentor prod aalujumpwlnwlemnqrus: 대상 0행(2026-12-09 조회)이라 실행하지 않음
