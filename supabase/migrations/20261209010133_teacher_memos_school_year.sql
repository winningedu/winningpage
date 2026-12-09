-- 교사 메모에 학년도를 단다(교 #61 [10-28] 2번, 교 #118 (2)). 담임은 현재 학년도 메모만, 지난 학년도 메모는 학교 관리자만 본다.
-- 마이그레이션은 스키마만 담으므로 기존 메모의 값 채우기는 supabase/data/20261209010134_teacher_memos_school_year_backfill.sql 이 맡는다.
-- 그 데이터 SQL 을 모든 DB 에서 돌린 뒤 NOT NULL 을 거는 마이그레이션을 따로 낸다.

alter table public.teacher_memos
  add column school_year smallint;

comment on column public.teacher_memos.school_year is '메모를 쓴 때 그 기관의 학년도(tenants.school_year). 담임은 현재 학년도 메모만 보고, 지난 학년도 메모는 학교 관리자만 본다. 값 채우기 전 행만 NULL 이고 서버는 NULL 을 현재 학년도로 읽는다.';
