// POST /api/growth/report 계약. 요청 한 번에 한 단계(1~8)를 실행한다.
// 모델 실패류 오류의 확장 멤버(attempts, issues, progress, terminal)는 problem 바디에 실리고 ApiResult.extra 로 읽힌다.

import { z } from "zod";
import { stepProgressSchema, uuidText } from "#shared/growth/contract.js";

/** 요청의 단계 번호. 1~8 정수만 받는다. */
const stepNumberSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
  z.literal(8),
]);

export const reportStepBody = z.object({
  reportId: uuidText,
  /** 1~8. */
  step: stepNumberSchema,
});

export const stepResponseSchema = z.object({
  reportId: z.string(),
  step: z.number(),
  /** done 은 이미 성공한 단계를 다시 요청한 멱등 응답이다. */
  result: z.enum(["ok", "done"]),
  attempts: z.number(),
  /** 8단계 성공이면 null(모든 단계 완료). */
  nextStep: z.number().nullable(),
  progress: z.array(stepProgressSchema),
  issues: z
    .array(
      z.object({
        code: z.string(),
        message: z.string(),
        path: z.string().optional(),
      }),
    )
    .optional(),
  /** 1단계 성공 직후 차감을 시도했을 때만 실린다. false 면 차감하지 못한 것. */
  charged: z.boolean().optional(),
  /** 8단계 성공 시. */
  completion: z
    .object({ issuedAt: z.string(), planItemCount: z.number() })
    .optional(),
});
