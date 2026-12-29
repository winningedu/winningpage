-- 스쿨멘토 교육칼럼(galleries) 본문의 위닝에듀 저장소 이미지 주소를 스쿨멘토 저장소 주소로 바꾼다.
-- 위닝에듀 편집기에서 본문을 복사해 붙인 글이라 이미지 주소가 위닝에듀 저장소를 가리킨다.
-- 위닝에듀의 고아 파일 정리(scripts/storage-gc.mjs)는 위닝에듀 DB만 읽으므로 이 이미지를 안 쓰는 파일로 본다.
-- 대상 DB: Schoolmentor prod aalujumpwlnwlemnqrus.
-- 실행 전에 이미지 파일을 스쿨멘토 banners 버킷의 같은 경로에 먼저 올린다. 경로가 같으므로 주소의 프로젝트 부분만 바꾼다.
-- 멱등: 위닝에듀 주소가 없는 행은 바꾸지 않는다.

begin;

update public.galleries
set content_json = replace(
  content_json::text,
  'https://ykrpjcsubmbenfcnwlzd.supabase.co/storage/v1/object/public/banners/column-body/',
  'https://aalujumpwlnwlemnqrus.supabase.co/storage/v1/object/public/banners/column-body/'
)::jsonb
where content_json::text like '%https://ykrpjcsubmbenfcnwlzd.supabase.co/storage/v1/object/public/banners/column-body/%';

do $$
declare
  missing text;
begin
  if exists (select 1 from public.galleries g where g::text like '%ykrpjcsubmbenfcnwlzd%') then
    raise exception '위닝에듀 저장소 주소가 남은 글이 있다';
  end if;

  select string_agg(distinct m[1], ', ') into missing
  from public.galleries g
  cross join lateral regexp_matches(g.content_json::text, 'aalujumpwlnwlemnqrus\.supabase\.co/storage/v1/object/public/banners/([^"\\ )<>?]+)', 'g') m
  where not exists (select 1 from storage.objects o where o.bucket_id = 'banners' and o.name = m[1]);
  if missing is not null then
    raise exception 'banners 버킷에 없는 이미지가 있다: %', missing;
  end if;
end
$$;

commit;

-- 실행 기록
-- 2026-12-29 dev(gjowqdiopinhixfivnkx): 1회 실행, exit 0. 대상 0행, 전후 값 같음.
-- 2026-12-29 Schoolmentor prod(aalujumpwlnwlemnqrus): 2회 실행, 모두 exit 0. 첫 실행에 11행의 이미지 주소 90개가 바뀜, 두 번째 실행은 바뀐 행 0.
