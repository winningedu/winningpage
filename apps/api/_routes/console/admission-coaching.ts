// GET /api/console/admission-coaching?grade=&groupId=&classId=&page=&pageSize=
//
// W10 입시 상담코칭. 입시를 앞둔 중3, 고3 학생만 현재 학년도 학년, 반, 번호 순으로 나눠 준다(교 #48, #215).
// 담임은 담당 학급만, 학교 관리자와 본사 대행은 전교를 본다. 이름은 담임만 실명이고 그 밖에는 서버에서 가린다.
// hasGrade3InScope 는 범위 안에 중3, 고3 학급이 하나라도 있는지다(없으면 화면이 안내만 보인다, 교 #148).
// 상담 상태(counselStatus)는 현재 학년도 counsel_statuses 행이 없으면 unset 이고 변경 일자(counselChangedAt)는 null 이다.

import type { Tables } from "@winning/core/db/database.types.js";
import {
  ADMISSION_GRADES,
  admissionQuerySchema,
  type admissionResponseSchema,
} from "@winning/shared/console/admission-coaching.js";
import type { CounselStatus } from "@winning/shared/console/counsel-status.js";
import type { z } from "zod";
import { loadDiagnosisStatus } from "#api/_lib/console/diagnosisStatus.js";
import {
  loadProfileNames,
  loadTenant,
  readAll,
} from "#api/_lib/console/directory.js";
import { loadGoalStatus } from "#api/_lib/console/goalStatus.js";
import { displayNamesFor } from "#api/_lib/console/maskName.js";
import { paginate } from "#api/_lib/console/paging.js";
import { scopeQuery } from "#api/_lib/console/scope.js";
import { loadScopedStudents } from "#api/_lib/console/studentScope.js";
import { consoleAuth } from "#api/_lib/hono/console.js";
import { consoleFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed } from "#api/_lib/hono/problem.js";
import { validate } from "#api/_lib/hono/validate.js";

type ClassRow = Pick<Tables<"classes">, "id" | "grade">;

// counsel_statuses.status 는 text 이고 서버가 네 값만 쓴다.
type CounselRow = Pick<
  Tables<"counsel_statuses">,
  "student_id" | "changed_at"
> & {
  status: CounselStatus;
};

const guard = consoleAuth({
  unhandledMessage: "입시 상담코칭 목록을 불러오지 못했습니다.",
  logLabel: "[console/admission-coaching]",
  headers: { "Cache-Control": "no-store" },
});

export const admissionCoaching = consoleFactory
  .createApp()
  .get("/", guard, validate("query", admissionQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const query = c.req.valid("query");
    const pageQuery = { page: query.page, pageSize: query.pageSize };

    const { schoolYear } = await loadTenant(admin, actor.tenantId);
    const [scopedClasses, students] = await Promise.all([
      readAll<ClassRow>(admin, "classes", "id, grade", (q) =>
        scopeQuery(q, actor, { classColumn: "id" }).eq(
          "school_year",
          schoolYear,
        ),
      ),
      loadScopedStudents(
        admin,
        actor,
        {
          grades: ADMISSION_GRADES,
          grade: query.grade,
          groupId: query.groupId || undefined,
          classId: query.classId || undefined,
        },
        { includeExtra: true },
      ),
    ]);
    // 학년 없는 다학년 학급에는 중3, 고3 학생이 있을 수 있어 범위 안으로 센다.
    const hasGrade3InScope = scopedClasses.some(
      (c) =>
        c.grade === null ||
        (ADMISSION_GRADES as readonly string[]).includes(c.grade),
    );

    const paged = paginate(students, pageQuery);
    const ids = paged.items.map((s) => s.studentId);
    const [names, goal, diagnosis, counsel] = await Promise.all([
      // 이름은 쪽과 상관없이 같은 학급의 겹침을 알려고 범위 전체를 읽는다.
      loadProfileNames(
        admin,
        students.map((s) => s.studentId),
      ),
      loadGoalStatus(admin, ids, new Date(), { streak: true }),
      loadDiagnosisStatus(admin, ids),
      readAll<CounselRow>(
        admin,
        "counsel_statuses",
        "student_id, status, changed_at",
        (q) =>
          q
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .in("student_id", ids),
        "student_id",
      ),
    ]);

    const counselOf = new Map(counsel.map((c) => [c.student_id, c]));
    const shownNames = displayNamesFor(
      actor,
      students.map((s) => ({
        id: s.studentId,
        group: s.classId,
        name: names.get(s.studentId) ?? "",
      })),
    );

    return c.json({
      ...paged,
      hasGrade3InScope,
      items: paged.items.map((s) => {
        const g = goal.get(s.studentId);
        const d = diagnosis.get(s.studentId);
        return {
          studentId: s.studentId,
          name: shownNames.get(s.studentId) ?? "",
          // grades 거름이 학년 없는 학생을 이미 뺐다.
          grade: s.grade as string,
          groupName: s.groupName,
          className: s.className,
          number: s.number,
          idealTarget: g?.ideal
            ? { university: g.ideal.university, department: g.ideal.department }
            : null,
          minTarget: g?.min
            ? { university: g.min.university, department: g.min.department }
            : null,
          execScore: d?.executionAvg ?? null,
          urgency: d?.urgency ?? null,
          counselStatus: counselOf.get(s.studentId)?.status ?? "unset",
          counselChangedAt: counselOf.get(s.studentId)?.changed_at ?? null,
        };
      }),
    } satisfies z.output<typeof admissionResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
