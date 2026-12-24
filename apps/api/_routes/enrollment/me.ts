// GET /api/enrollment/me
//
// 학생 본인의 올해 학적(학년, 그룹, 반, 번호)과 열린 변경 신청을 돌려준다(사 #109, #110, #40). 응답 계약은 packages/shared/enrollment/me.ts 다.
// 학생은 student_enrollments 를 읽을 수 있지만 학급 이름(classes)은 읽을 수 없어 서버가 이름까지 풀어 준다.
// 학생 id 는 토큰에서만 정한다.

import { startEarly } from "@winning/core/concurrency/startEarly.js";
import type { meResponse } from "@winning/shared/enrollment/me.js";
import type { z } from "zod";
import {
  type ClassInfo,
  loadClassIndex,
  loadTenant,
} from "#api/_lib/console/directory.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";

function classParts(classes: Map<string, ClassInfo>, classId: string | null) {
  const cls = classId ? classes.get(classId) : undefined;
  return { groupName: cls?.groupName ?? null, className: cls?.name ?? null };
}

const guard = user({
  unhandledMessage: "학적을 불러오지 못했습니다.",
  logLabel: "enrollment/me",
  headers: { "Cache-Control": "no-store" },
});

export const enrollmentMe = userFactory
  .createApp()
  .get("/", guard, async (c) => {
    const studentId = c.var.user.id;
    const admin = c.var.supabaseAdmin;

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("tenant_id")
      .eq("id", studentId)
      .maybeSingle();
    if (profileError) throw new Error("profile lookup failed");
    const tenantId = profile?.tenant_id as string | null | undefined;
    if (!tenantId) {
      return c.json({
        orgType: null,
        isCatchAll: false,
        isPremium: false,
        enrollment: null,
        pending: null,
      } satisfies z.output<typeof meResponse>);
    }

    // 학급 목록은 기관 id 만 있으면 읽혀 기관 읽기와 함께 시작한다. 기관 읽기가 실패하면 그 오류가 먼저다.
    const classesRead = startEarly(loadClassIndex(admin, tenantId));
    const tenant = await loadTenant(admin, tenantId);
    const [classes, enrollmentRead, pendingRead] = await Promise.all([
      classesRead,
      admin
        .from("student_enrollments")
        .select("school_year, grade, class_id, number")
        .eq("student_id", studentId)
        .eq("tenant_id", tenantId)
        .eq("school_year", tenant.schoolYear)
        .eq("status", "active")
        .maybeSingle(),
      admin
        .from("enrollment_changes")
        .select("to_grade, to_class_id, to_number, created_at")
        .eq("student_id", studentId)
        .eq("tenant_id", tenantId)
        .eq("school_year", tenant.schoolYear)
        .eq("status", "pending")
        .maybeSingle(),
    ]);
    if (enrollmentRead.error || pendingRead.error) {
      throw new Error("enrollment lookup failed");
    }
    const row = enrollmentRead.data;
    const pending = pendingRead.data;

    return c.json({
      orgType: tenant.orgType,
      isCatchAll: tenant.isCatchAll,
      isPremium: tenant.isPremium,
      enrollment: row
        ? {
            schoolYear: row.school_year,
            grade: row.grade,
            ...classParts(classes, row.class_id),
            number: row.number,
          }
        : null,
      pending: pending
        ? {
            grade: pending.to_grade,
            ...classParts(classes, pending.to_class_id),
            number: pending.to_number,
            createdAt: pending.created_at,
          }
        : null,
    } satisfies z.output<typeof meResponse>);
  })
  .all("/", methodNotAllowed("GET"));
