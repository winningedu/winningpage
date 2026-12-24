// 콘솔 화면이 함께 쓰는 학생 범위 읽기.
// 목록(W7, W8, W10): 기관의 현재 학년도 재학생 중 학급이 정해진 학생을 범위(담임은 담당 학급, 관리자와 대행은 전교)로 거르고 학년, 그룹, 반, 번호 순으로 준다.
// 한 명 열기(W9 코칭, 메모, 서비스 상세): 현재 학년도 재학생만 열린다. 졸업생과 지난 담임의 옛 학급은 범위 밖이라 404 다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { gradeFilterMatches } from "@winning/core/console/enrollmentInput.js";
import type { Tables } from "@winning/core/db/database.types.js";
import {
  compareClassName,
  gradeRank,
  loadClassIndex,
  loadTenant,
  readAll,
} from "#api/_lib/console/directory.js";
import {
  loadExtraClasses,
  loadStudentIdsWithExtraIn,
  readByStudentChunks,
} from "#api/_lib/console/extraClasses.js";
import {
  assertInScope,
  outOfScope,
  scopeQuery,
} from "#api/_lib/console/scope.js";
import type { ConsoleActor } from "#api/_lib/console/types.js";

export interface ScopedStudent {
  studentId: string;
  /** 프리미엄 회원만 비어 있을 수 있다(그 밖의 기관은 반이 있으면 학년이 있다). */
  grade: string | null;
  classId: string;
  className: string;
  groupId: string | null;
  groupName: string | null;
  number: number | null;
  /** includeExtra 를 켰을 때만 있다. 그 학년도 추가 반의 학급 id 전부. */
  extraClassIds?: string[];
}

/** includeExtra: 담임 범위와 학급 거름에 추가 반을 함께 본다(기본 꺼짐). */
export interface ExtraOption {
  includeExtra?: boolean | undefined;
}

export interface StudentFilter {
  /** 허용할 학년들. 없으면 전체. */
  grades?: readonly string[] | undefined;
  grade?: string | undefined;
  groupId?: string | undefined;
  classId?: string | undefined;
}

type EnrollmentRow = Pick<
  Tables<"student_enrollments">,
  "student_id" | "grade" | "class_id" | "number"
>;

export type ScopedEnrollment = EnrollmentRow;

/** 입시를 앞둔 학년(W10 대상). */
/**
 * 담임이 주 학급이 아니라 추가 반으로만 맡은 학생인가. 이 담임에게는 주 학급의 번호를 보여 주지 않는다(추가 반은 번호를 받지 않는다).
 * 관리자와 대행은 항상 false 라 주 학급 번호를 그대로 본다.
 */
export function reachedOnlyViaExtra(
  actor: ConsoleActor,
  primaryClassId: string | null,
): boolean {
  return (
    actor.kind === "homeroom" &&
    (primaryClassId === null || !actor.classIds.includes(primaryClassId))
  );
}

/** 담임이 추가 반으로만 맡은 학생이면 주 학급 번호를 null 로, 아니면 그대로 준다. */
export function visibleNumber(
  actor: ConsoleActor,
  primaryClassId: string | null,
  number: number | null,
): number | null {
  return reachedOnlyViaExtra(actor, primaryClassId) ? null : number;
}

/**
 * 범위 안 학생을 학년, 그룹, 반, 번호 순으로 준다.
 * 담임이 추가 반으로만 맡은 학생은 `number` 가 null 이다. 실제 번호가 필요한 코드는 DB 를 직접 읽어야 한다.
 */
export async function loadScopedStudents(
  admin: SupabaseClient,
  actor: ConsoleActor,
  filter: StudentFilter = {},
  options: ExtraOption = {},
): Promise<ScopedStudent[]> {
  const { schoolYear } = await loadTenant(admin, actor.tenantId);
  const includeExtra = options.includeExtra === true;
  const [primaryRows, classes, extraOnlyIds] = await Promise.all([
    readAll<EnrollmentRow>(
      admin,
      "student_enrollments",
      "student_id, grade, class_id, number",
      (q) =>
        scopeQuery(q, actor, { classColumn: "class_id" })
          .eq("school_year", schoolYear)
          .eq("status", "active"),
    ),
    loadClassIndex(admin, actor.tenantId),
    includeExtra && actor.kind === "homeroom"
      ? loadStudentIdsWithExtraIn(
          admin,
          actor.tenantId,
          schoolYear,
          actor.classIds,
        )
      : Promise.resolve([]),
  ]);

  let rows = primaryRows;
  let extraByStudent = new Map<string, string[]>();
  if (includeExtra) {
    const known = new Set(primaryRows.map((r) => r.student_id));
    const missing = extraOnlyIds.filter((id) => !known.has(id));
    const extraRows = await readByStudentChunks(missing, (chunk) =>
      readAll<EnrollmentRow>(
        admin,
        "student_enrollments",
        "student_id, grade, class_id, number",
        (q) =>
          q
            .eq("tenant_id", actor.tenantId)
            .eq("school_year", schoolYear)
            .eq("status", "active")
            .in("student_id", chunk),
      ),
    );
    rows = [...primaryRows, ...extraRows];
    const links = await loadExtraClasses(
      admin,
      actor.tenantId,
      schoolYear,
      rows.map((r) => r.student_id),
    );
    extraByStudent = new Map();
    for (const link of links) {
      const list = extraByStudent.get(link.student_id) ?? [];
      list.push(link.class_id);
      extraByStudent.set(link.student_id, list);
    }
  }

  const students: ScopedStudent[] = [];
  for (const row of rows) {
    const cls = row.class_id ? classes.get(row.class_id) : undefined;
    if (!cls) continue;
    if (filter.grades && !(row.grade && filter.grades.includes(row.grade)))
      continue;
    const extraClassIds = extraByStudent.get(row.student_id) ?? [];
    // 주 학급에서 맞지 않아도 추가 반의 학년이 맞으면 보인다.
    if (
      !gradeFilterMatches(filter.grade, row.grade, cls.grade) &&
      !extraClassIds.some((id) =>
        gradeFilterMatches(
          filter.grade,
          classes.get(id)?.grade ?? null,
          classes.get(id)?.grade,
        ),
      )
    )
      continue;
    if (
      filter.classId &&
      cls.id !== filter.classId &&
      !extraClassIds.includes(filter.classId)
    )
      continue;
    if (
      filter.groupId &&
      cls.groupId !== filter.groupId &&
      !extraClassIds.some((id) => classes.get(id)?.groupId === filter.groupId)
    )
      continue;
    students.push({
      studentId: row.student_id,
      grade: row.grade,
      classId: cls.id,
      className: cls.name,
      groupId: cls.groupId,
      groupName: cls.groupName,
      number: visibleNumber(actor, row.class_id, row.number),
      ...(includeExtra ? { extraClassIds } : {}),
    });
  }
  students.sort(
    (a, b) =>
      gradeRank(a.grade) - gradeRank(b.grade) ||
      (a.groupName ?? "").localeCompare(b.groupName ?? "", "ko") ||
      compareClassName(a.className, b.className) ||
      (a.number ?? 100) - (b.number ?? 100) ||
      a.studentId.localeCompare(b.studentId),
  );
  return students;
}

/**
 * 범위 안이면 학적을 돌려주고, 학적이 없거나 범위 밖이면 404 NOT_FOUND 를 던진다(Hono 라우트용).
 * 담임이 추가 반으로만 맡은 학생은 `number` 가 null 이다. 실제 번호가 필요한 코드는 DB 를 직접 읽어야 한다.
 */
export async function requireScopedEnrollment(
  admin: SupabaseClient,
  actor: ConsoleActor,
  studentId: string,
  options: ExtraOption = {},
): Promise<ScopedEnrollment> {
  const { schoolYear } = await loadTenant(admin, actor.tenantId);
  const [enrollment] = await readAll<ScopedEnrollment>(
    admin,
    "student_enrollments",
    "student_id, grade, class_id, number",
    (q) =>
      q
        .eq("tenant_id", actor.tenantId)
        .eq("student_id", studentId)
        .eq("school_year", schoolYear)
        .eq("status", "active"),
  );
  // 학적이 없는 경우도 범위 밖과 같은 404 다(다른 기관의 id 가 있는지 알려 주지 않는다).
  if (!enrollment) throw outOfScope();
  if (options.includeExtra && actor.kind === "homeroom") {
    const links = await loadExtraClasses(admin, actor.tenantId, schoolYear, [
      studentId,
    ]);
    if (links.some((l) => actor.classIds.includes(l.class_id)))
      return {
        ...enrollment,
        number: visibleNumber(actor, enrollment.class_id, enrollment.number),
      };
  }
  assertInScope(actor, {
    tenantId: actor.tenantId,
    classId: enrollment.class_id,
  });
  return enrollment;
}
