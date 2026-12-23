// GET /api/console/classes 응답 계약. 학급 목록(W13 필터, W13b 선택지, 담임 없는 반 안내)이다.
// 브라우저는 useClasses 가 읽어 학년, 그룹, 반 선택지를 만든다.

import { z } from "zod";

export type ClassOption = z.output<typeof classOptionSchema>;

export const classesQuerySchema = z.object({
  /** 없으면 기관의 현재 학년도. */
  year: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
});

export const classOptionSchema = z.object({
  id: z.string(),
  /** 학년 없는 다학년 학급은 null. */
  grade: z.string().nullable(),
  groupId: z.string().nullable(),
  groupName: z.string().nullable(),
  name: z.string(),
  hasHomeroom: z.boolean(),
});

export const classesResponseSchema = z.object({
  classes: z.array(classOptionSchema),
});
