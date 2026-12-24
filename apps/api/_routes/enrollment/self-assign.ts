// POST /api/enrollment/self-assign  { grade, groupName?, className, number? }
//
// 학급이 비어 있는 학생이 스스로 학급과 번호를 정한다(사 #109). 계약은 packages/shared/enrollment/self-assign.ts 다.
// fn_enrollment_join 은 service_role 전용이다. 학생 id 는 토큰에서, 기관은 학생 프로필에서 서버가 정해
// 넘기고 본문의 id 는 쓰지 않는다. 이미 학급이 있으면 DB 가 막는다(WC079).

import { normalizeClassName } from "@winning/core/console/className.js";
import {
  isEnrollmentGrade,
  isEnrollmentNumber,
} from "@winning/core/console/enrollmentInput.js";
import {
  selfAssignBody,
  type selfAssignResponse,
} from "@winning/shared/enrollment/self-assign.js";
import type { z } from "zod";
import { loadTenant } from "#api/_lib/console/directory.js";
import { enrollmentRpcProblem } from "#api/_lib/console/enrollmentErrors.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { siteConfigOrClosed } from "#api/_lib/site.js";

interface SelfAssign {
  grade: string;
  groupName: string | null;
  className: string;
  number: number | null;
}

function parseBody(body: z.output<typeof selfAssignBody>): SelfAssign {
  const { grade, groupName, className, number } = body;
  const invalid = () =>
    new ProblemError(400, "입력 값을 확인해 주세요.", "BAD_REQUEST");
  if (!isEnrollmentGrade(grade)) throw invalid();
  if (typeof className !== "string" || className.trim() === "") throw invalid();
  if (groupName != null && typeof groupName !== "string") throw invalid();
  if (number != null && !isEnrollmentNumber(number)) throw invalid();
  return {
    grade,
    groupName: groupName ?? null,
    className,
    number: number ?? null,
  };
}

const guard = user({
  unhandledMessage: "반을 정하지 못했습니다.",
  logLabel: "enrollment/self-assign",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentSelfAssign = userFactory
  .createApp()
  .post("/", guard, validate("json", selfAssignBody), async (c) => {
    const studentId = c.var.user.id;
    const admin = c.var.supabaseAdmin;
    const body = parseBody(c.req.valid("json"));
    const className = normalizeClassName(body.className);
    if (className === "") {
      throw new ProblemError(
        400,
        "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
        "CLASS_INVALID",
      );
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("tenant_id")
      .eq("id", studentId)
      .maybeSingle();
    if (profileError) throw new Error("profile lookup failed");
    if (!profile?.tenant_id) {
      throw new ProblemError(404, "기관을 찾을 수 없어요.", "NOT_FOUND");
    }

    const tenant = await loadTenant(admin, profile.tenant_id as string);
    // 프리미엄 기관의 반은 지정이 정한다. 소속이 안 바뀌어 DB 트리거가 못 잡으므로 여기서 막는다.
    if (tenant.isPremium) {
      throw new ProblemError(
        403,
        "위닝에듀 프리미엄 회원은 반을 직접 정할 수 없어요.",
        "FORBIDDEN",
      );
    }
    // 기타 기관을 두는 사이트(catchAllTenant)에서 기타 소속은 반을 직접 정하지 않는다(결정 77, 98.9). 화면만 숨기지 않고 서버도 막는다.
    if (siteConfigOrClosed().features.catchAllTenant && tenant.isCatchAll) {
      throw new ProblemError(
        403,
        "기타 소속은 반을 직접 정할 수 없어요.",
        "FORBIDDEN",
      );
    }

    const { data, error } = await admin.rpc("fn_enrollment_join", {
      p_student: studentId,
      p_tenant: profile.tenant_id as string,
      p_grade: body.grade,
      p_group_name: body.groupName as string,
      p_class_name: className,
      p_number: body.number as number,
    });
    if (error) {
      const problem = enrollmentRpcProblem(error);
      if (problem) throw problem;
      throw new Error("fn_enrollment_join failed");
    }
    const row = (
      data as
        | { enrollment_id: string; class_id: string | null; version: number }[]
        | null
    )?.[0];
    if (!row) throw new Error("fn_enrollment_join returned no row");

    return c.json({
      enrollmentId: row.enrollment_id,
      classId: row.class_id,
      version: row.version,
    } satisfies z.output<typeof selfAssignResponse>);
  })
  .all("/", methodNotAllowed("POST"));
