// GET /api/console/teachers/connect-preview 요청, 응답 계약. 학생 가입 연결 미리보기(W14, 교 #119, 결정 6)가 쓴다.

import { z } from "zod";

export type ConnectPreviewResult = z.output<
  typeof connectPreviewResponseSchema
>;

export const connectPreviewQuerySchema = z.object({
  name: z.string().optional(),
  grade: z.string().optional(),
  groupId: z.string().optional(),
  className: z.string().optional(),
  number: z.string().optional(),
});

/** 담임 선생님이 없는 반이면 homeroomName 이 null 이다. */
export const connectPreviewResponseSchema = z.discriminatedUnion("result", [
  z.object({ result: z.literal("no_class") }),
  z.object({
    result: z.literal("ok"),
    homeroomName: z.string().nullable(),
  }),
  z.object({
    result: z.literal("already_signed_up"),
    homeroomName: z.string().nullable(),
  }),
  z.object({
    result: z.literal("number_taken"),
    homeroomName: z.string().nullable(),
    /** 스쿨멘토는 가린 이름, 위닝은 실명이다(결정 8, 30). */
    holderName: z.string(),
  }),
]);
