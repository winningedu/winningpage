// 다른 사이트 칼럼 가져오기 계약(GET, POST /api/admin/column-import). 서버(apps/api/_routes/admin/column-import.ts)와
// 브라우저(apps/web/src/pages/admin/column-import/)가 함께 쓴다.

import { z } from "zod";

export const COLUMN_IMPORT_CODE = {
  /** 503. 원본 사이트를 읽지 못했거나 응답 모양이 다르다. */
  SOURCE_UNAVAILABLE: "COLUMN_SOURCE_UNAVAILABLE",
  /** 409. 이 사이트에 같은 제목의 칼럼이 있다. */
  ALREADY_EXISTS: "COLUMN_ALREADY_EXISTS",
} as const;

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

/** POST 본문. 원본 사이트의 칼럼 id 하나. publish 가 false 면 임시저장으로 넣는다. 빠뜨려 공개되지 않게 필수다. */
export const columnImportBody = z.object({
  id: z.uuid(),
  publish: z.boolean(),
});

/** POST 201. 이 사이트에 만든 행. */
export const columnImported = z.object({ id: z.string(), title: z.string() });
