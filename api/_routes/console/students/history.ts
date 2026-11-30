// GET /api/console/students/history?grade=&groupId=&classId=&q=&page=&pageSize=
//
// W13 학생 조회와 이력. 기관의 현재 학년도 재학생을 학년, 반, 번호(번호 없음은 뒤) 순으로 나눠 준다.
// 담임은 담당 학급 학생만, 학교 관리자와 본사 대행은 전교를 본다. 이름은 담임만 실명이고 그 밖에는 서버에서 가린다.
// q 는 실명 부분 일치다. 이력은 지난 학년도의 학급까지 최신순이고, 이용 서비스 수는 쪽에 보이는 학생만 센다.

import type { z } from "zod";
import {
  studentHistoryQuerySchema,
  type studentHistoryResponseSchema,
} from "../../../../shared/console/students/history.js";
import type { Tables } from "../../../../src/types/database.types.js";
import {
  compareClassName,
  gradeRank,
  loadClassIndex,
  loadProfileNames,
  loadTenant,
  readAll,
} from "../../../_lib/console/directory.js";
import { gradeFilterMatches } from "../../../_lib/console/enrollmentInput.js";
import { displayNamesFor } from "../../../_lib/console/maskName.js";
import { paginate } from "../../../_lib/console/paging.js";
import { scopeQuery } from "../../../_lib/console/scope.js";
import {
  loadServiceUsage,
  SERVICE_KEYS,
} from "../../../_lib/console/serviceUsage.js";
import { consoleAuth } from "../../../_lib/hono/console.js";
import { consoleFactory } from "../../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../../_lib/hono/problem.js";
import { validate } from "../../../_lib/hono/validate.js";

type EnrollmentRow = Pick<
  Tables<"student_enrollments">,
  "student_id" | "school_year" | "grade" | "class_id" | "number" | "version"
>;

const COLUMNS = "student_id, school_year, grade, class_id, number, version";

const guard = consoleAuth({
  unhandledMessage: "학생 목록을 불러오지 못했습니다.",
  logLabel: "[console/students/history]",
  headers: { "Cache-Control": "no-store" },
});

export const studentsHistory = consoleFactory
  .createApp()
  .get("/", guard, validate("query", studentHistoryQuerySchema), async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;
    const query = c.req.valid("query");
    const pageQuery = { page: query.page, pageSize: query.pageSize };
    const grade = query.grade || undefined;
    const groupId = query.groupId || undefined;
    const classId = query.classId || undefined;
    const q = query.q?.trim().toLowerCase() || undefined;

    const { schoolYear } = await loadTenant(admin, actor.tenantId);
    const [current, allYears, classes] = await Promise.all([
      readAll<EnrollmentRow>(admin, "student_enrollments", COLUMNS, (query) =>
        scopeQuery(query, actor, { classColumn: "class_id" })
          .eq("school_year", schoolYear)
          .eq("status", "active"),
      ),
      readAll<EnrollmentRow>(admin, "student_enrollments", COLUMNS, (query) =>
        query.eq("tenant_id", actor.tenantId),
      ),
      loadClassIndex(admin, actor.tenantId),
    ]);

    const names = await loadProfileNames(
      admin,
      current.map((e) => e.student_id),
    );
    const shownNames = displayNamesFor(
      actor,
      current.map((e) => ({
        id: e.student_id,
        group: e.class_id,
        name: names.get(e.student_id) ?? "",
      })),
    );
    const matches = current
      .filter((e) =>
        gradeFilterMatches(
          grade,
          e.grade,
          e.class_id ? classes.get(e.class_id)?.grade : undefined,
        ),
      )
      .filter((e) => !classId || e.class_id === classId)
      .filter(
        (e) =>
          !groupId ||
          (e.class_id !== null && classes.get(e.class_id)?.groupId === groupId),
      )
      .filter(
        (e) => !q || (names.get(e.student_id) ?? "").toLowerCase().includes(q),
      );
    const classOf = (e: EnrollmentRow) =>
      e.class_id ? classes.get(e.class_id) : undefined;
    matches.sort(
      (a, b) =>
        gradeRank(a.grade) - gradeRank(b.grade) ||
        (classOf(a)?.groupName ?? "").localeCompare(
          classOf(b)?.groupName ?? "",
          "ko",
        ) ||
        compareClassName(classOf(a)?.name ?? "", classOf(b)?.name ?? "") ||
        (a.number ?? 100) - (b.number ?? 100) ||
        a.student_id.localeCompare(b.student_id),
    );

    const paged = paginate(matches, pageQuery);
    const shownIds = paged.items.map((e) => e.student_id);
    const services = await loadServiceUsage(admin, shownIds);
    const historyOf = new Map<string, EnrollmentRow[]>();
    for (const e of allYears) {
      if (shownIds.includes(e.student_id)) {
        historyOf.set(e.student_id, [
          ...(historyOf.get(e.student_id) ?? []),
          e,
        ]);
      }
    }

    return c.json({
      ...paged,
      items: paged.items.map((e) => {
        const cls = classOf(e);
        return {
          studentId: e.student_id,
          name: shownNames.get(e.student_id) ?? "",
          grade: e.grade,
          groupName: cls?.groupName ?? null,
          history: (historyOf.get(e.student_id) ?? [])
            .sort((a, b) => b.school_year - a.school_year)
            .map((h) => {
              const hc = h.class_id ? classes.get(h.class_id) : undefined;
              return {
                schoolYear: h.school_year,
                grade: h.grade,
                groupName: hc?.groupName ?? null,
                className: hc?.name ?? null,
              };
            }),
          servicesUsed: services.get(e.student_id)?.length ?? 0,
          servicesTotal: SERVICE_KEYS.length,
          enrollment: {
            grade: e.grade,
            groupId: cls?.groupId ?? null,
            classId: e.class_id,
            className: cls?.name ?? null,
            number: e.number,
            version: e.version,
          },
        };
      }),
    } satisfies z.output<typeof studentHistoryResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
