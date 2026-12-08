-- 온라인문의 첨부 버킷 qna-attachments 생성(impl-plan.md 3절 버킷).
-- 대상 DB: dev gjowqdiopinhixfivnkx, Winning prod ykrpjcsubmbenfcnwlzd, Schoolmentor prod aalujumpwlnwlemnqrus.
-- 아직 실행하지 않았다. 소유자 승인이 필요하고, dev 에서 먼저 실행한다(supabase/data/README.md).
-- 순서: dev, Winning prod, Schoolmentor prod. 운영 두 곳은 출시일 스위치 true 파일보다 먼저 실행하고
--   select id, file_size_limit, allowed_mime_types from storage.buckets where id = 'qna-attachments' 로 1행을 확인한다.
-- 비공개 버킷이다. 접근 정책은 만들지 않는다(서비스 롤과 서버가 발급한 서명 토큰만 쓴다).
-- 크기 한도 31457280(30MB)과 허용 형식은 shared/qna/uploads.ts 의 QNA_FILE_MAX_BYTES, QNA_MIME_TYPES 와 같아야 한다
-- (supabase/grants/qna.test.ts 가 대조한다).
-- 멱등: 이미 있으면 같은 값으로 맞출 뿐 다시 실행해도 변경이 없다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('qna-attachments', 'qna-attachments', false, 31457280, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 실행 기록
-- 2026-12-04 dev(gjowqdiopinhixfivnkx): storage.buckets qna-attachments 0행 > 1행(31457280 바이트, image/jpeg, image/png, application/pdf). 다시 실행해도 변화 없음.
-- 2026-12-04 Winning prod(ykrpjcsubmbenfcnwlzd), Schoolmentor prod(aalujumpwlnwlemnqrus): storage.buckets qna-attachments 0행 > 1행.
