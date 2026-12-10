-- 목적: teacher_memos.school_year 를 기존 행에 채운다(20261209010133_teacher_memos_school_year.sql 다음에 실행).
-- 학년도 넘김(rollover)이 아직 없었으므로 기존 메모는 모두 그 기관의 현재 학년도(tenants.school_year)에 속한다.
-- 대상 DB: dev, Winning prod, Schoolmentor prod 각각. 멱등: school_year 가 NULL 인 행만 바꾼다.
-- 실행한 뒤 NULL 이 0건인지 확인하고, NOT NULL 을 거는 마이그레이션을 낸다.

update public.teacher_memos m
   set school_year = t.school_year
  from public.tenants t
 where t.id = m.tenant_id
   and m.school_year is null;

-- 실행 기록 (2026-12-10)
-- dev gjowqdiopinhixfivnkx: NULL 0건, 바꿀 행 없음.
-- Winning prod ykrpjcsubmbenfcnwlzd: NULL 2건, school_year 2026 으로 2건 채움, 재실행해도 변화 없음.
-- Schoolmentor prod aalujumpwlnwlemnqrus: NULL 2건, school_year 2026 으로 2건 채움, 재실행해도 변화 없음.
