// 교육칼럼 읽기 계약(galleries, column_categories). 읽기 정책은 활성 행만 anon 에 준다.
// 행 타입은 아래 zod 스키마에서 나온다. jsonb 열(content_json, image_urls)은 저장된 값이라 다시 파싱하지 않는다(unknown, A2).

import { z } from "zod";

export type ColumnRow = z.output<typeof columnRowSchema>;
export type ColumnBodyPost = z.output<typeof columnBodyPostSchema>;

const columnRowSchema = z.looseObject({
  id: z.union([z.string(), z.number()]),
  title: z.string().exactOptional(),
  category: z.string().nullable().exactOptional(),
  content: z.string().nullable().exactOptional(),
  content_json: z.unknown().exactOptional(),
  image_url: z.string().nullable().exactOptional(),
  banner_image_url: z.string().nullable().exactOptional(),
  image_urls: z.unknown().exactOptional(),
  view_count: z.number().exactOptional(),
  is_featured: z.boolean().exactOptional(),
  published_at: z.string().nullable().exactOptional(),
  created_at: z.string().nullable().exactOptional(),
});

// 본문 컴포넌트가 읽는 글 모양. 소비처마다(galleries 행, admission_posts 행, faqs 어댑터, 어드민 미리보기) 모양이 조금씩 다르다.
// 읽는 필드(id, content_json, content)만 좁혀 두고 나머지는 열어 둔다(호출부의 더 넓은 행 타입을 그대로 받기 위함). 타입만 쓴다.
const columnBodyPostSchema = z.looseObject({
  id: z.union([z.string(), z.number()]).exactOptional(),
  content_json: z.unknown().exactOptional(),
  content: z.string().nullable().exactOptional(),
});

/** GET /api/board/column-categories */
export const columnCategoriesResponse = z.object({
  items: z.array(z.string()),
});

/** GET /api/board/columns */
export const columnsResponse = z.object({
  items: z.array(columnRowSchema),
});

/** GET /api/board/column?id= */
export const columnQuery = z.object({ id: z.uuid() });

export const columnResponse = z.object({ item: columnRowSchema });
