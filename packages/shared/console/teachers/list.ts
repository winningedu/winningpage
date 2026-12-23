// GET /api/console/teachers/list 요청, 응답 계약(W14 교사 정보 입력관리). 한 줄이 학급 하나이고 같은 선생님은 여러 줄에 나온다(교 #222).

import { z } from "zod";
import { accountsQuerySchema } from "#shared/console/teachers/accounts.js";

export type RosterRow = z.output<typeof rosterRowSchema>;
export type TeacherSummary = z.output<typeof teacherSummarySchema>;

export const listQuerySchema = accountsQuerySchema.extend({
  grade: z.string().optional(),
  groupId: z.string().optional(),
});

export const accountStatusSchema = z.enum(["active", "inactive", "unissued"]);

/** 담임이 없는 학급은 teacher 가 null, 학급이 없는 담임은 classId 가 null 인 한 줄이다. */
export const rosterRowSchema = z.object({
  classId: z.string().nullable(),
  grade: z.string().nullable(),
  groupName: z.string().nullable(),
  className: z.string().nullable(),
  activeStudents: z.number().int(),
  teacher: z.object({ id: z.string(), name: z.string() }).nullable(),
  loginId: z.string().nullable(),
  accountStatus: accountStatusSchema.nullable(),
  classCount: z.number().int(),
});

/** 선택 삭제와 조건 일괄 삭제의 후보(학교 관리자 포함). 쪽에 걸리지 않는다. */
export const teacherSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["homeroom", "school_admin"]),
  status: z.enum(["active", "inactive"]),
  hasAccount: z.boolean(),
  activeStudents: z.number().int(),
  classes: z.array(
    z.object({
      grade: z.string().nullable(),
      groupId: z.string().nullable(),
      groupName: z.string().nullable(),
      name: z.string(),
    }),
  ),
});

export const listResponseSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  pageCount: z.number().int(),
  items: z.array(rosterRowSchema),
  teachers: z.array(teacherSummarySchema),
});
