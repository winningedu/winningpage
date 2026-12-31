// 다른 사이트 칼럼 가져오기 계약(GET, POST /api/admin/column-import). 서버(apps/api/_routes/admin/column-import.ts)와
// 브라우저(apps/web/src/pages/admin/column-import/)가 함께 쓴다.

import { z } from "zod";

/** 원본 사이트 GET /api/board/columns 응답에서 가져오기에 필요한 모양. 나머지 열은 그대로 통과시킨다. */
export const columnSource = z.object({
  items: z.array(
    z.looseObject({
      id: z.string(),
      title: z.string(),
      category: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
});

/** GET 200. 이 사이트에 아직 없는 칼럼, 최신순. */
export const columnImportList = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      category: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
});
