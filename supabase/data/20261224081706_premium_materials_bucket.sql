-- 프리미엄 안내문과 리포트 자료 버킷 premium-materials 생성.
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 비공개 버킷이다. 접근 정책은 만들지 않는다(서비스 롤과 서버가 발급한 서명 주소만 쓴다).
-- 크기 한도 52428800(50MB)과 허용 형식은 shared/premium/materials.ts 의 PREMIUM_FILE_RULES, PREMIUM_MIME_BY_EXT 와
-- 같아야 한다(supabase/grants/premiumMaterialsBucket.test.ts 가 대조한다).
-- 멱등: 이미 있으면 같은 값으로 맞출 뿐 다시 실행해도 변경이 없다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('premium-materials', 'premium-materials', false, 52428800, array[
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'application/x-hwp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 실행 기록
-- 2026-12-26 dev(gjowqdiopinhixfivnkx): 실행함. 다시 실행해도 바뀐 값 없음.
-- 2026-12-30 Winning prod(ykrpjcsubmbenfcnwlzd): 2회 실행, 모두 exit 0. 버킷 0개에서 1개(비공개, 52428800, 형식 8개). 두 번째 실행 뒤에도 값이 같음.
-- 2026-12-30 Schoolmentor prod(aalujumpwlnwlemnqrus): 2회 실행, 모두 exit 0. 버킷 0개에서 1개(비공개, 52428800, 형식 8개). 두 번째 실행 뒤에도 값이 같음.
