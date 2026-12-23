-- 교육칼럼 게시물 상단 배너를 목록 썸네일(image_urls)과 따로 둔다.
-- 값이 없으면 상단에 이미지를 띄우지 않는다. 썸네일을 대신 쓰지 않는다.

ALTER TABLE "public"."galleries" ADD COLUMN "banner_image_url" text;

COMMENT ON COLUMN "public"."galleries"."banner_image_url" IS '게시물 상단 배너 이미지 주소. 비어 있으면 상단에 이미지를 띄우지 않는다. 목록 썸네일은 image_urls 를 쓴다.';
