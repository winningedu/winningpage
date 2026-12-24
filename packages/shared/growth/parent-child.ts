// 학부모가 성장설계 자녀 화면을 열 때 연결 여부를 묻는 계약. GET /api/growth/parent-child 의 쿼리와 응답 스키마.
// 연결(approved)된 자녀가 아니면 403 NOT_LINKED 다. 이름은 profiles.name 이라 비어 있을 수 있다.

import { z } from "zod";

export const PARENT_CHILD_ERROR = { NOT_LINKED: "NOT_LINKED" } as const;

export const parentChildQuery = z.object({ childId: z.guid() });

export const parentChildResponse = z.object({
  childName: z.string().nullable(),
});
