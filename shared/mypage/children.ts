// 학부모 자녀 목록 계약. GET /api/mypage/children 의 응답 스키마와 타입.
// fn_parent_children 의 행에서 화면이 쓰는 칸만 싣는다. pending 연결은 services 가 빈 배열이다.

import { z } from "zod";

export type MyChild = z.output<typeof myChild>;

const childService = z.object({
  program_key: z.string(),
  program_name: z.string(),
  remaining: z.number().nullable(),
  unlimited_period: z.boolean().nullable(),
  expires_at: z.string().nullable(),
});

export const myChild = z.object({
  link_id: z.string(),
  student_profile_id: z.string(),
  link_status: z.string(),
  linked_at: z.string().nullable(),
  student_name: z.string().nullable(),
  school_type: z.string().nullable(),
  school_name: z.string().nullable(),
  services: z.array(childService),
});

export const childrenResponse = z.looseObject({
  items: z.array(myChild),
});

/** services 는 jsonb 라 서버가 이 스키마로 좁힌다. */
export const childServices = z.array(childService);
