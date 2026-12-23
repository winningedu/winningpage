// GET /api/console/teachers/accounts 요청, 응답 계약(W16 교사 계정 관리).

import { z } from "zod";

export type AccountItem = z.output<typeof accountItemSchema>;

const pageNumber = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number);

export const accountsQuerySchema = z.object({
  page: pageNumber.optional(),
  pageSize: pageNumber.optional(),
});

const accountClassSchema = z.object({
  id: z.string(),
  grade: z.string().nullable(),
  groupId: z.string().nullable(),
  groupName: z.string().nullable(),
  name: z.string(),
  isPrimary: z.boolean(),
  activeStudents: z.number().int(),
});

export const accountItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(["homeroom", "school_admin"]),
  phoneLast4: z.string(),
  /** Auth 의 마지막 로그인 시각(ISO). 없거나 읽지 못하면 null. */
  lastLoginAt: z.string().nullable(),
  loginId: z.string(),
  status: z.enum(["active", "inactive"]),
  passwordSet: z.boolean(),
  /** 등록 시각(ISO, UTC). */
  createdAt: z.string(),
  /** 마지막 계정 안내 알림톡 결과(W16 알림톡 발송, 사 #120). 발송 기록이 없으면 null. */
  sendStatus: z.enum(["sent", "failed"]).nullable(),
  classes: z.array(accountClassSchema),
});

export const accountsResponseSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  pageCount: z.number().int(),
  items: z.array(accountItemSchema),
});
