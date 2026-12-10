// GET /api/console/students/detail?studentId=
//
// W6a 학생 상세. 이름은 실명으로 보인다(목록에서만 가린다, 결정 35). 담임은 담당 학급 학생만 읽고
// 범위 밖과 다른 기관의 학생은 404 로 숨긴다. 여는 일은 접근 로그에 남긴다(교 #36).

import type { z } from "zod";
import {
  studentDetailQuerySchema,
  type studentDetailResponseSchema,
} from "../../../../shared/console/students/detail.js";
import type { Database, Tables } from "../../../../src/types/database.types.js";
import { writeConsoleAuditLog } from "../../../_lib/console/audit.js";
import {
  loadClassIndex,
  loadHomeroomName,
  loadTenant,
  readAll,
} from "../../../_lib/console/directory.js";
import { loadExtraClasses } from "../../../_lib/console/extraClasses.js";
import {
  loadServiceSummaries,
  serviceFlags,
} from "../../../_lib/console/serviceSummary.js";
import {
  loadServiceUsage,
  SERVICE_KEYS,
} from "../../../_lib/console/serviceUsage.js";
import {
  reachedOnlyViaExtra,
  requireScopedEnrollment,
} from "../../../_lib/console/studentScope.js";
import type { ServiceKey } from "../../../_lib/console/types.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

type EnrollmentRow = Pick<
  Tables<"student_enrollments">,
  "school_year" | "grade" | "class_id" | "number"
>;

type UsageStateRow =
  Database["public"]["Functions"]["fn_tenant_usage_state"]["Returns"][number];

// 서비스 키와 이용 한도 테이블의 program_key 가 다른 서비스.
const PROGRAM_KEY: Record<ServiceKey, string> = {
  diagnosis: "diagnose",
  goal: "target",
  growth: "growth",
  performance: "suhaeng",
  selfeval: "selfeval",
  inquiry: "inquiry",
};

const guard = consoleAuth({
  unhandledMessage: "학생 정보를 불러오지 못했습니다.",
  logLabel: "[console/students/detail]",
  headers: { "Cache-Control": "no-store" },
});

export const studentsDetail = consoleFactory
  .createApp()
  .get("/", guard, validate("query", studentDetailQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const { studentId } = c.req.valid("query");

    const current = await requireScopedEnrollment(admin, actor, studentId, {
      includeExtra: true,
    });

    const [
      rows,
      classes,
      profiles,
      used,
      usageStates,
      summaries,
      flags,
      homeroomName,
      extraLinks,
    ] = await Promise.all([
      readAll<EnrollmentRow>(
        admin,
        "student_enrollments",
        "school_year, grade, class_id, number",
        (q) => q.eq("tenant_id", actor.tenantId).eq("student_id", studentId),
      ),
      loadClassIndex(admin, actor.tenantId),
      readAll<Pick<Tables<"profiles">, "name" | "created_at" | "last_seen_at">>(
        admin,
        "profiles",
        "name, created_at, last_seen_at",
        (q) => q.eq("id", studentId),
      ),
      loadServiceUsage(admin, [studentId]),
      Promise.all(
        SERVICE_KEYS.map(async (key) => {
          const { data, error } = await admin.rpc("fn_tenant_usage_state", {
            p_profile: studentId,
            p_program_key: PROGRAM_KEY[key],
          });
          if (error) throw new Error("usage state lookup failed");
          const states: UsageStateRow[] | null = data;
          return states?.[0];
        }),
      ),
      loadServiceSummaries(admin, studentId),
      readAll<{ student_id: string }>(
        admin,
        "student_flags",
        "student_id",
        (q) => q.eq("tenant_id", actor.tenantId).eq("student_id", studentId),
        "student_id",
      ),
      loadHomeroomName(admin, actor.tenantId, current.class_id),
      loadTenant(admin, actor.tenantId).then(({ schoolYear }) =>
        loadExtraClasses(admin, actor.tenantId, schoolYear, [studentId]),
      ),
    ]);
    const profile = profiles[0];
    const slotOf = (r: Omit<EnrollmentRow, "school_year">) => {
      const cls = r.class_id ? classes.get(r.class_id) : undefined;
      return {
        grade: r.grade,
        groupName: cls?.groupName ?? null,
        className: cls?.name ?? null,
        number: reachedOnlyViaExtra(actor, current.class_id) ? null : r.number,
      };
    };

    await writeConsoleAuditLog(
      {
        supabaseAdmin: admin,
        userId: c.var.userId,
        user: c.var.user,
        console: actor,
      },
      { action: "view", resourceKey: "studentDetail", targetId: studentId },
    );

    return c.json({
      studentId,
      name: profile?.name ?? "",
      joinedAt: profile?.created_at
        ? new Date(profile.created_at).toISOString()
        : null,
      lastSeenAt: profile?.last_seen_at ?? null,
      flagged: flags.length > 0,
      enrollment: {
        ...slotOf(current),
        classId: current.class_id,
        homeroomName,
      },
      summaries,
      canManageExtraClasses: actor.kind !== "homeroom" && !actor.readOnly,
      extraClasses: extraLinks.flatMap((l) => {
        const cls = classes.get(l.class_id);
        return cls ? [{ classId: cls.id, className: cls.name }] : [];
      }),
      history: [...rows]
        .sort((a, b) => b.school_year - a.school_year)
        .map((r) => ({ schoolYear: r.school_year, ...slotOf(r) })),
      services: serviceFlags(used.get(studentId) ?? []),
      usage: SERVICE_KEYS.map((key, i) => {
        const state = usageStates[i];
        return {
          key,
          monthUsed: state?.month_used ?? null,
          monthLimit: state?.month_limit ?? null,
          monthRemaining: state?.month_remaining ?? null,
          termUsed: state?.term_used ?? null,
          termLimit: state?.term_limit ?? null,
          termRemaining: state?.term_remaining ?? null,
        };
      }),
    } satisfies z.output<typeof studentDetailResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
