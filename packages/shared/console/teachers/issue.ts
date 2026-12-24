// POST /api/console/teachers/issue 요청, 응답 계약. 계정이 없는 담임에게 계정을 발급하거나 학교 관리자를 발급한다(W16b).

import { z } from "zod";
import { registerResponseSchema } from "#shared/console/teachers/register.js";

export type IssueRequest = z.input<typeof issueRequestSchema>;

/** 학교 관리자 발급(같은 사람이면 승격)은 이름과 전화번호, 담임 발급은 이미 등록된 교사 id 를 받는다. */
export const issueRequestSchema = z.union([
  z.object({
    role: z.literal("school_admin"),
    name: z.string(),
    phone: z.string(),
  }),
  z.object({ teacherId: z.string(), role: z.never().optional() }),
]);

/** 담임 발급은 verdict 와 sendStatus 없이 teacherId, loginId, tempPassword 만 싣는다. */
export const issueResponseSchema = registerResponseSchema.partial({
  verdict: true,
});
