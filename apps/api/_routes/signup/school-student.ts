// POST /api/signup/school-student
//
// 스쿨멘토 학생 가입 확정. 위닝 배포에서는 404. 요청, 응답 계약은 packages/shared/signup/school-student.ts 다.
//
//   200 { linkCode, tenantName }
//   400 VALIDATION_FAILED(본문 칸, errors[].path 가 칸 이름) / VALIDATION { field }(토큰 이메일, DB 가 가린 칸)
//       / TIME_ZONE_REQUIRED / CLASS_REQUIRED / CLASS_INVALID / CLIENT_IP_MISSING / IDENTITY_REQUIRED 등 가입 확정 오류
//   401 UNAUTHENTICATED, 403 EMAIL_NOT_VERIFIED, 404 NOT_FOUND(위닝 배포) / TENANT_NOT_FOUND, 429 WC068
//
// 검사 순서는 사이트 게이트, 이메일 인증, 교사 합성 이메일, 요청 IP, 본문 형식이다(본문 검증 앞의 검사는 gate 미들웨어).

import {
  schoolStudentBody,
  type schoolStudentResponseSchema,
} from "@winning/shared/signup/school-student.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  assertSchoolmentorSite,
  requireClientIp,
} from "#api/_lib/signup/gate.js";
import {
  assertStudentEmail,
  signUpSchoolStudent,
} from "#api/_lib/signup/schoolStudent.js";
import { recordSignupTimeZone } from "#api/_lib/signup/signupTimeZone.js";

const guard = user({
  unhandledMessage: "가입하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  logLabel: "[signup/school-student]",
  headers: { "Cache-Control": "no-store" },
});

// 본문 검증보다 먼저 보는 검사. 이메일은 브라우저가 이미 인증을 마친 Auth 사용자(토큰)에서 읽는다.
const gate = userFactory.createMiddleware(async (c, next) => {
  assertSchoolmentorSite();
  assertStudentEmail(c.var.user);
  requireClientIp(c);
  await next();
});

export const schoolStudent = userFactory
  .createApp()
  .post("/", guard, gate, validate("json", schoolStudentBody), async (c) => {
    await recordSignupTimeZone(
      c.var.supabaseAdmin,
      c.var.user.id,
      c.var.timeZone,
    );
    const result = await signUpSchoolStudent(
      c.var.supabaseAdmin,
      c.var.user.id,
      requireClientIp(c),
      c.req.valid("json"),
    );
    return c.json(
      result satisfies z.output<typeof schoolStudentResponseSchema>,
    );
  })
  .all("/", methodNotAllowed("POST"));
