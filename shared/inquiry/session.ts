// 심화탐구 세션 부트스트랩 계약. POST /api/inquiry/session 의 요청과 응답(명세 No.20, 21, 118, 개발계획 부록 A 1번).
// 오류: INVALID_BODY 400, NO_ENTITLEMENT 403, SESSION_LOCKED 409, QUOTA_EXHAUSTED 429 (스쿨멘토는 403, 429 에 tenantReason 이 더 실린다).

import { z } from "zod";
import {
  assetViewSchema,
  handoffViewSchema,
  quotaViewSchema,
  recordCandidateSchema,
  sessionInfoSchema,
  sessionViewSchema,
  topicViewSchema,
} from "#shared/inquiry/contract.js";

export type SessionBody = z.input<typeof sessionBody>;
export type SessionResponse = z.output<typeof sessionResponse>;

/** resume 은 열린 세션 조회, create 는 정보 입력 제출. */
export const sessionBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("create"), info: sessionInfoSchema }),
]);

export const sessionResponse = z.object({
  session: sessionViewSchema.nullable(),
  /** student_profiles 의 학년, 학기, 진로. 없으면 null. 학년은 졸업, N수 같은 값도 올 수 있다. */
  profile: z
    .object({
      gradeLabel: z.string().nullable(),
      semester: z.number().nullable(),
      career: z.string().nullable(),
    })
    .nullable(),
  quota: quotaViewSchema,
  handoff: handoffViewSchema.nullable(),
  records: z.array(recordCandidateSchema),
  subjectCounts: z.array(z.object({ subject: z.string(), count: z.number() })),
  assets: z.array(assetViewSchema),
  topics: z.array(topicViewSchema),
  gradeNote: z.string().nullable(),
  replyResent: z.boolean(),
});
