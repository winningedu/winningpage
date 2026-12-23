// POST /api/enrollment/request-change  { grade?, groupName?, className?, number? }
//
// 학생이 자기 학적(학년, 학급, 번호) 변경을 신청한다(사 #110). 학생 id 는 받지 않는다. 계약은 packages/shared/enrollment/request-change.ts 다.
// 학생 본인 토큰의 클라이언트로 fn_request_enrollment_change 를 불러 auth.uid() 가 학생이 되게 한다.
// 열린 신청은 학생당 하나이고, 승인은 콘솔의 decide 라우트가 한다.

import { normalizeClassName } from "@winning/core/console/className.js";
import {
  isEnrollmentGrade,
  isEnrollmentNumber,
} from "@winning/core/console/enrollmentInput.js";
import {
  requestChangeBody,
  type requestChangeResponse,
} from "@winning/shared/enrollment/request-change.js";
import type { z } from "zod";
import { enrollmentRpcProblem } from "#api/_lib/console/enrollmentErrors.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { createSupabaseUserClient } from "#api/_lib/supabaseUser.js";

interface ChangeFields {
  grade: string | null;
  groupName: string | null;
  className: string | null;
  number: number | null;
}

// 비운 학급은 지금 값을 유지한다는 뜻이다. 빈 문자열은 null 과 같게 보낸다.
function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function parseBody(body: z.output<typeof requestChangeBody>): ChangeFields {
  const { grade, groupName, className, number } = body;
  const invalid = () =>
    new ProblemError(400, "입력 값을 확인해 주세요.", "BAD_REQUEST");
  if (grade != null && !isEnrollmentGrade(grade)) throw invalid();
  if (groupName != null && typeof groupName !== "string") throw invalid();
  if (className != null && typeof className !== "string") throw invalid();
  if (number != null && !isEnrollmentNumber(number)) throw invalid();
  const parsed: ChangeFields = {
    grade: grade ?? null,
    groupName: blankToNull(groupName),
    className: blankToNull(className),
    number: number ?? null,
  };
  const changesNothing = Object.values(parsed).every(
    (v) => v === null || v === "",
  );
  if (changesNothing) throw invalid();
  return parsed;
}

const guard = user({
  unhandledMessage: "변경 신청을 보내지 못했습니다.",
  logLabel: "enrollment/request-change",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentRequestChange = userFactory
  .createApp()
  .post("/", guard, validate("json", requestChangeBody), async (c) => {
    const body = parseBody(c.req.valid("json"));
    // 비운 반은 지금 반을 유지한다는 뜻이라 null 그대로 두고, 적은 반만 숫자로 맞춘다.
    const className =
      body.className === null ? null : normalizeClassName(body.className);
    if (className === "") {
      throw new ProblemError(
        400,
        "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
        "CLASS_INVALID",
      );
    }

    const { data: changeId, error } = await createSupabaseUserClient(
      c.var.token,
    ).rpc("fn_request_enrollment_change", {
      p_to_grade: body.grade as string,
      p_to_group_name: body.groupName as string,
      p_to_class_name: className as string,
      p_to_number: body.number as number,
    });
    if (error) {
      const problem = enrollmentRpcProblem(error);
      if (problem) throw problem;
      throw new Error("fn_request_enrollment_change failed");
    }
    if (typeof changeId !== "string") {
      throw new Error("fn_request_enrollment_change returned no id");
    }

    return c.json({ changeId } satisfies z.output<
      typeof requestChangeResponse
    >);
  })
  .all("/", methodNotAllowed("POST"));
