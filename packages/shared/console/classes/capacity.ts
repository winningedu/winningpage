// PATCH /api/console/classes/capacity 요청과 응답 계약. W7 정원 입력(사 #150)이다.

import { z } from "zod";

export const MAX_CAPACITY = 32767;
const MAX_ITEMS = 500;

export const capacityRequestSchema = z.object({
  items: z
    .array(
      z.object({
        classId: z.string().min(1),
        /** 1 이상의 정수, null 은 정원을 비운다. */
        capacity: z.number().int().min(1).max(MAX_CAPACITY).nullable(),
      }),
    )
    .min(1)
    .max(MAX_ITEMS)
    .refine(
      (items) => new Set(items.map((i) => i.classId)).size === items.length,
      "같은 학급을 두 번 넣을 수 없어요.",
    ),
});

export const capacityResponseSchema = z.object({
  /** 값이 바뀌어 실제로 쓴 학급 수. */
  updated: z.number(),
});
