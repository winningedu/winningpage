// /api/console/groups 요청과 응답 계약. 그룹 관리(W11)의 목록(GET)과 만들기(POST)다.
// 목록은 그룹 관리 화면과 그룹 선택지(useGroups)가 함께 읽는다.

import { z } from "zod";

export type ConsoleGroup = z.output<typeof groupSchema>;

export const groupSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** 올해 학급의 재학생 수. fn_group_soft_delete 가 막는 기준과 같다. */
  studentCount: z.number(),
});

export const groupsResponseSchema = z.object({
  groups: z.array(groupSchema),
});

export const createGroupRequestSchema = z.object({
  name: z.string().trim().min(1, "그룹 이름을 입력해 주세요."),
});

export const createGroupResponseSchema = z.object({
  groupId: z.string(),
});
