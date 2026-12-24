// 학생 범위 읽기 계약: 추가 반(includeExtra)을 켜면 담임은 추가 반 학생도 한 번씩 보고, 끄면 지금과 같다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test } from "vitest";
import {
  loadScopedStudents,
  requireScopedEnrollment,
} from "#api/_lib/console/studentScope.js";
import type { ConsoleActor } from "#api/_lib/console/types.js";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** eq, in, order, range, maybeSingle 만 흉내 내는 메모리 클라이언트. 필터는 행에 그대로 적용한다. */
function fakeAdmin(tables: Tables): SupabaseClient {
  const from = (table: string) => {
    const filters: ((row: Row) => boolean)[] = [];
    let window: [number, number] | null = null;
    const run = () => {
      const rows = (tables[table] ?? []).filter((r) =>
        filters.every((f) => f(r)),
      );
      return window ? rows.slice(window[0], window[1] + 1) : rows;
    };
    const q = {
      select: () => q,
      eq: (col: string, v: unknown) => {
        filters.push((r) => r[col] === v);
        return q;
      },
      in: (col: string, vs: unknown[]) => {
        filters.push((r) => vs.includes(r[col]));
        return q;
      },
      order: () => q,
      range: (a: number, b: number) => {
        window = [a, b];
        return q;
      },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
      then: (resolve: (v: unknown) => unknown) =>
        resolve({ data: run(), error: null }),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const HOMEROOM: ConsoleActor = {
  kind: "homeroom",
  tenantId: "t1",
  teacherId: "teacher-1",
  classIds: ["c1"],
  proxySessionId: null,
  mustChangePassword: false,
  loginId: "kim01",
  readOnly: false,
};

const klass = (id: string, name: string) => ({
  id,
  tenant_id: "t1",
  school_year: 2026,
  grade: "중1",
  group_id: null,
  name,
});

function world(extra: Row[] = []): Tables {
  const enroll = (student_id: string, class_id: string, number: number) => ({
    id: `e-${student_id}`,
    tenant_id: "t1",
    student_id,
    school_year: 2026,
    status: "active",
    grade: "중1",
    class_id,
    number,
  });
  return {
    tenants: [{ id: "t1", school_year: 2026, time_zone: "Asia/Seoul" }],
    classes: [klass("c1", "1반"), klass("c2", "2반")],
    class_groups: [],
    student_enrollments: [enroll("s-own", "c1", 1), enroll("s-other", "c2", 2)],
    student_extra_classes: extra,
  };
}

const extraRow = (
  student_id: string,
  class_id: string,
  school_year = 2026,
) => ({
  tenant_id: "t1",
  student_id,
  school_year,
  class_id,
});

describe("loadScopedStudents includeExtra", () => {
  test("a homeroom with only an extra class sees the student once with the primary class data", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1")]));

    const students = await loadScopedStudents(
      admin,
      HOMEROOM,
      {},
      { includeExtra: true },
    );

    expect(students.map((s) => s.studentId)).toEqual(["s-own", "s-other"]);
    expect(students[1]).toMatchObject({
      studentId: "s-other",
      classId: "c2",
      grade: "중1",
      number: null,
      extraClassIds: ["c1"],
    });
  });

  test("a student in the teacher's own primary class keeps the number even with an extra class", async () => {
    const admin = fakeAdmin(world([extraRow("s-own", "c2")]));

    const students = await loadScopedStudents(
      admin,
      HOMEROOM,
      {},
      { includeExtra: true },
    );

    expect(students).toHaveLength(1);
    expect(students[0]).toMatchObject({ studentId: "s-own", number: 1 });
  });

  test("an admin sees the primary number of a student who has extra classes", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1")]));

    const students = await loadScopedStudents(
      admin,
      { ...HOMEROOM, kind: "school_admin", classIds: [] },
      {},
      { includeExtra: true },
    );

    expect(students.map((s) => [s.studentId, s.number])).toEqual([
      ["s-own", 1],
      ["s-other", 2],
    ]);
  });

  test("a classId filter matches the primary or an extra class", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1")]));

    const students = await loadScopedStudents(
      admin,
      { ...HOMEROOM, classIds: ["c1", "c2"] },
      { classId: "c1" },
      { includeExtra: true },
    );

    expect(students.map((s) => s.studentId)).toEqual(["s-own", "s-other"]);
  });

  test("a groupId filter matches an extra class's group only with includeExtra, and grade stays primary-only", async () => {
    const tables = world([extraRow("s-other", "c1")]);
    tables.classes = [
      { ...klass("c1", "1반"), group_id: "g1" },
      { ...klass("c2", "2반"), group_id: "g2" },
    ];
    const admin = fakeAdmin(tables);
    const ADMIN = { ...HOMEROOM, classIds: ["c1", "c2"] };

    const withExtra = await loadScopedStudents(
      admin,
      ADMIN,
      { groupId: "g1" },
      { includeExtra: true },
    );
    const without = await loadScopedStudents(admin, ADMIN, { groupId: "g1" });
    const otherGrade = await loadScopedStudents(
      admin,
      ADMIN,
      { groupId: "g1", grade: "고1" },
      { includeExtra: true },
    );

    expect(withExtra.map((s) => s.studentId)).toEqual(["s-own", "s-other"]);
    expect(without.map((s) => s.studentId)).toEqual(["s-own"]);
    expect(otherGrade).toEqual([]);
  });

  test("grade=mixed with a mixed class id keeps a student who belongs to that class only as an extra class, and without the option stays hidden", async () => {
    const tables = world([extraRow("s-other", "c1")]);
    tables.classes = [
      { ...klass("c1", "다학년"), grade: null },
      klass("c2", "2반"),
    ];
    const admin = fakeAdmin(tables);
    const filter = { grade: "mixed", classId: "c1" };

    const withExtra = await loadScopedStudents(admin, HOMEROOM, filter, {
      includeExtra: true,
    });
    const without = await loadScopedStudents(admin, HOMEROOM, filter);

    expect(withExtra.map((s) => s.studentId)).toEqual(["s-other", "s-own"]);
    expect(without.map((s) => s.studentId)).toEqual(["s-own"]);
  });

  test("without the option the result is the same as before and carries no extra field", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1")]));

    const students = await loadScopedStudents(admin, HOMEROOM);

    expect(students.map((s) => s.studentId)).toEqual(["s-own"]);
    expect(students[0]).not.toHaveProperty("extraClassIds");
  });

  test("a student whose primary and extra classes are both the teacher's appears once", async () => {
    const admin = fakeAdmin(
      world([extraRow("s-own", "c1"), extraRow("s-own", "c2")]),
    );

    const students = await loadScopedStudents(
      admin,
      HOMEROOM,
      {},
      { includeExtra: true },
    );

    expect(students).toHaveLength(1);
    expect(students[0]?.extraClassIds).toEqual(["c1", "c2"]);
  });

  test("an extra row of another school year grants nothing", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1", 2025)]));

    const students = await loadScopedStudents(
      admin,
      HOMEROOM,
      {},
      { includeExtra: true },
    );

    expect(students.map((s) => s.studentId)).toEqual(["s-own"]);
    expect(students[0]?.extraClassIds).toEqual([]);
  });

  test("an admin is unscoped and still gets extraClassIds", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1")]));

    const students = await loadScopedStudents(
      admin,
      { ...HOMEROOM, kind: "school_admin", classIds: [] },
      {},
      { includeExtra: true },
    );

    expect(students.map((s) => [s.studentId, s.extraClassIds])).toEqual([
      ["s-own", []],
      ["s-other", ["c1"]],
    ]);
  });
});

describe("loadScopedStudents and a student without a grade (premium member)", () => {
  const ADMIN: ConsoleActor = {
    ...HOMEROOM,
    kind: "school_admin",
    classIds: [],
  };
  const withMember = () => {
    const tables = world();
    tables.classes = [
      klass("c1", "1반"),
      klass("c2", "2반"),
      { ...klass("cm", "다학년"), grade: null },
    ];
    tables.student_enrollments?.push({
      id: "e-s-member",
      tenant_id: "t1",
      student_id: "s-member",
      school_year: 2026,
      status: "active",
      grade: null,
      class_id: "cm",
      number: 3,
    });
    return tables;
  };

  test("lists the student last with a null grade", async () => {
    const students = await loadScopedStudents(fakeAdmin(withMember()), ADMIN);

    expect(students.map((s) => [s.studentId, s.grade])).toEqual([
      ["s-own", "중1"],
      ["s-other", "중1"],
      ["s-member", null],
    ]);
  });

  test("screens that filter by grade leave the student out", async () => {
    const admin = fakeAdmin(withMember());

    const byGrade = await loadScopedStudents(admin, ADMIN, { grade: "중1" });
    const byGrades = await loadScopedStudents(admin, ADMIN, {
      grades: ["중1"],
    });

    expect(byGrade.map((s) => s.studentId)).toEqual(["s-own", "s-other"]);
    expect(byGrades.map((s) => s.studentId)).toEqual(["s-own", "s-other"]);
  });

  test("a non-premium tenant, where every classed student has a grade, gets the same list", async () => {
    const students = await loadScopedStudents(fakeAdmin(world()), ADMIN);

    expect(students.map((s) => [s.studentId, s.grade])).toEqual([
      ["s-own", "중1"],
      ["s-other", "중1"],
    ]);
  });
});

describe("requireScopedEnrollment includeExtra", () => {
  test("allows a teacher who only has the student as an extra class", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1")]));

    const enrollment = await requireScopedEnrollment(
      admin,
      HOMEROOM,
      "s-other",
      { includeExtra: true },
    );

    expect(enrollment).toMatchObject({
      student_id: "s-other",
      class_id: "c2",
      number: null,
    });
  });

  test("keeps the number when the student's primary class is the teacher's own", async () => {
    const admin = fakeAdmin(world([extraRow("s-own", "c2")]));

    const enrollment = await requireScopedEnrollment(admin, HOMEROOM, "s-own", {
      includeExtra: true,
    });

    expect(enrollment.number).toBe(1);
  });

  test("refuses with 404 when neither the primary nor an extra class is the teacher's", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c3")]));

    await expect(
      requireScopedEnrollment(admin, HOMEROOM, "s-other", {
        includeExtra: true,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  test("without the option an extra-only teacher is still refused", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1")]));

    await expect(
      requireScopedEnrollment(admin, HOMEROOM, "s-other"),
    ).rejects.toMatchObject({ status: 404 });
  });

  test("an extra row of another school year grants nothing", async () => {
    const admin = fakeAdmin(world([extraRow("s-other", "c1", 2025)]));

    await expect(
      requireScopedEnrollment(admin, HOMEROOM, "s-other", {
        includeExtra: true,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  test("an admin is unaffected", async () => {
    const admin = fakeAdmin(world());

    const enrollment = await requireScopedEnrollment(
      admin,
      { ...HOMEROOM, kind: "school_admin", classIds: [] },
      "s-other",
      { includeExtra: true },
    );

    expect(enrollment).toMatchObject({ student_id: "s-other", number: 2 });
  });
});
