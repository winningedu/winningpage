// POST /api/enrollment/join-tenant  { code, grade, className, groupName?, number? }
//
// 기타 소속 학생이 소속코드로 기관을 스스로 옮긴다(결정 96). 학생 id 는 토큰에서만 정하고 기관은 서버가 코드로 다시 찾는다. 계약은 packages/shared/enrollment/join-tenant.ts 다.
// 반은 필수, 번호는 선택 1~99(결정 98.10)이다. 그룹은 화면이 학원일 때만 받고 DB 가 등록 여부를 본다(WC080).
// 프로필, 학적, 열린 변경 신청 정리는 DB 함수 한 번의 트랜잭션이라 실패하면 소속이 그대로다. 위닝 배포에서는 404.

import { normalizeClassName } from "@winning/core/console/className.js";
import {
  isEnrollmentGrade,
  isEnrollmentNumber,
} from "@winning/core/console/enrollmentInput.js";
import {
  joinTenantBody,
  type joinTenantResponse,
} from "@winning/shared/enrollment/join-tenant.js";
import type { z } from "zod";
import { enrollmentRpcProblem } from "#api/_lib/console/enrollmentErrors.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { mapSignupRpcError } from "#api/_lib/signup/errors.js";
import { siteConfigOrClosed } from "#api/_lib/site.js";

interface JoinTenant {
  code: string;
  grade: string;
  groupName: string | null;
  className: string;
  number: number | null;
}

const badRequest = () =>
  new ProblemError(400, "입력 값을 확인해 주세요.", "BAD_REQUEST");

function parseBody(body: z.output<typeof joinTenantBody>): JoinTenant {
  const { code, grade, groupName, className, number } = body;
  if (typeof code !== "string" || !code.trim()) throw badRequest();
  if (!isEnrollmentGrade(grade)) throw badRequest();
  if (typeof className !== "string" || !className.trim()) {
    throw new ProblemError(400, "반을 입력해 주세요.", "CLASS_REQUIRED");
  }
  const normalizedClass = normalizeClassName(className);
  if (normalizedClass === "") {
    throw new ProblemError(
      400,
      "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
      "CLASS_INVALID",
    );
  }
  if (groupName != null && typeof groupName !== "string") throw badRequest();
  if (number != null && !isEnrollmentNumber(number)) throw badRequest();
  return {
    code: code.trim(),
    grade,
    groupName: groupName || null,
    className: normalizedClass,
    number: number ?? null,
  };
}

const guard = user({
  unhandledMessage: "소속을 옮기지 못했어요. 잠시 후 다시 시도해 주세요.",
  logLabel: "enrollment/join-tenant",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentJoinTenant = userFactory
  .createApp()
  .post("/", guard, validate("json", joinTenantBody), async (c) => {
    if (!siteConfigOrClosed().features.catchAllTenant) {
      throw new ProblemError(404, "찾을 수 없어요.", "NOT_FOUND");
    }
    const studentId = c.var.user.id;
    const body = parseBody(c.req.valid("json"));
    const admin = c.var.supabaseAdmin;

    const { data, error } = await admin.rpc("fn_catch_all_join_tenant", {
      p_user: studentId,
      p_code: body.code,
      p_grade: body.grade,
      p_group_name: body.groupName as string,
      p_class_name: body.className,
      p_number: body.number as number,
    });
    if (error) {
      // 번호 중복은 가입 화면과 같은 문구를 쓴다. 신청자 이름과 같은지만 보고 점유 학생 이름은 싣지 않는다.
      if (error.code === "WC077") {
        const { data: me, error: meError } = await admin
          .from("profiles")
          .select("name")
          .eq("id", studentId)
          .maybeSingle();
        if (meError) throw new Error("profile name lookup failed");
        const taken = mapSignupRpcError(
          error,
          typeof me?.name === "string" ? me.name : "",
        );
        if (taken) {
          throw new ProblemError(taken.status, taken.message, taken.code);
        }
      }
      const problem = enrollmentRpcProblem(error);
      if (problem) throw problem;
      throw new Error("fn_catch_all_join_tenant failed");
    }
    const row = data?.[0];
    if (!row) {
      throw new ProblemError(
        404,
        "소속코드를 다시 확인해 주세요.",
        "TENANT_NOT_FOUND",
      );
    }
    return c.json({
      tenantId: row.tenant_id,
      tenantName: row.tenant_name,
      enrollmentId: row.enrollment_id,
    } satisfies z.output<typeof joinTenantResponse>);
  })
  .all("/", methodNotAllowed("POST"));
