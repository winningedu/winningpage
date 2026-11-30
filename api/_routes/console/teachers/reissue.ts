// POST /api/console/teachers/reissue  { teacherId }
//
// 임시 비밀번호 재발급(사 #148, 결정 16). 비밀번호 설정 전인 계정에만 허용하고, 알림톡 발송을 연결한 뒤에는
// 마지막 발송이 실패한 계정에만 허용한다.
// 새 해시를 저장하고 Auth 비밀번호를 바꿔 옛 임시 비밀번호를 무효로 한다. 평문은 응답에 한 번만 싣는다.
// 권한: 학교 관리자 또는 본사 대행.

import type { z } from "zod";
import { TEACHER_ERROR } from "../../../../shared/console/contract.js";
import {
  reissueRequestSchema,
  type reissueResponseSchema,
} from "../../../../shared/console/teachers/reissue.js";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import {
  reissueTeacherAccount,
  teacherProblem,
} from "../../../_lib/console/teacherManage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

const REISSUE_REFUSALS = {
  not_found: [404, "대상을 찾을 수 없습니다.", PROBLEM_CODE.NOT_FOUND],
  no_account: [
    409,
    "계정이 아직 없습니다. 계정을 먼저 발급해 주세요.",
    TEACHER_ERROR.NO_ACCOUNT,
  ],
  password_set: [
    409,
    "이미 비밀번호를 설정한 계정은 임시 비밀번호를 다시 발급할 수 없습니다.",
    TEACHER_ERROR.PASSWORD_ALREADY_SET,
  ],
  busy: [
    409,
    "같은 계정의 임시 비밀번호를 다시 발급하고 있습니다. 잠시 뒤 다시 시도해 주세요.",
    TEACHER_ERROR.IN_PROGRESS,
  ],
  send_not_failed: [
    409,
    "마지막 발송이 실패한 경우에만 다시 발급할 수 있습니다.",
    TEACHER_ERROR.SEND_NOT_FAILED,
  ],
} as const;

const guard = consoleAuth({
  consoleRole: "schoolAdmin",
  unhandledMessage: "임시 비밀번호를 다시 발급하지 못했습니다.",
  logLabel: "[console/teachers/reissue]",
  headers: { "Cache-Control": "no-store" },
});

export const teachersReissue = consoleFactory
  .createApp()
  .post("/", guard, validate("json", reissueRequestSchema), async (c) => {
    const { teacherId } = c.req.valid("json");

    let result: Awaited<ReturnType<typeof reissueTeacherAccount>>;
    try {
      result = await reissueTeacherAccount(
        {
          supabaseAdmin: c.var.supabaseAdmin,
          userId: c.var.userId,
          user: c.var.user,
          console: c.var.consoleActor,
        },
        teacherId,
      );
    } catch (error) {
      throw teacherProblem(error) ?? error;
    }
    if (result.status !== "reissued") {
      const [status, message, code] = REISSUE_REFUSALS[result.status];
      throw new ProblemError(status, message, code);
    }
    return c.json({
      tempPassword: result.tempPassword,
    } satisfies z.output<typeof reissueResponseSchema>);
  })
  .all("/", methodNotAllowed("POST"));
