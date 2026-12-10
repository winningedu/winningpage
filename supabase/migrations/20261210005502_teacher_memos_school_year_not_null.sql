-- 교사 메모 학년도(school_year)를 NOT NULL 로 건다(20261209010133_teacher_memos_school_year.sql 의 후속).
-- 값 채우기(supabase/data/20261209010134_teacher_memos_school_year_backfill.sql)를 dev, Winning prod, Schoolmentor prod 에서 모두 돌려 NULL 이 0건임을 확인한 뒤 낸다.
-- 마이그레이션은 스키마만 담는다.

alter table public.teacher_memos alter column school_year set not null;
