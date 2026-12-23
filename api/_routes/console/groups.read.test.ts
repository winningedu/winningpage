// GET /api/console/groups 계약 검증(W11 그룹 관리 목록). 재학생 수는 fn_group_soft_delete 와 같은 규칙으로 센다.

import { groupsResponseSchema } from "@winning/shared/console/groups.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/console/groups" };
const get = () => callRoute(route, { method: "GET" });

let studentSeq = 0;
const enrollment = (
  classId: string | null,
  over: Record<string, unknown> = {},
) => ({
  student_id: `s-${++studentSeq}`,
  tenant_id: "tenant-1",
  school_year: 2026,
  status: "active",
  class_id: classId,
  ...over,
});

const extra = (
  studentId: string,
  classId: string,
  over: Record<string, unknown> = {},
) => ({
  student_id: studentId,
  class_id: classId,
  tenant_id: "tenant-1",
  school_year: 2026,
  ...over,
});

const withExtras = (rows: Record<string, unknown>[]) => {
  kit.state.rows.student_extra_classes = (f) => matchRows(rows, f);
};

beforeEach(() => {
  studentSeq = 0;
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학원" });
  kit.state.rows.class_groups = (f) =>
    matchRows(
      [
        { id: "g-b", tenant_id: "tenant-1", name: "B레벨", deleted_at: null },
        { id: "g-a", tenant_id: "tenant-1", name: "A레벨", deleted_at: null },
        {
          id: "g-del",
          tenant_id: "tenant-1",
          name: "지운",
          deleted_at: "2026-01-01",
        },
        { id: "g-x", tenant_id: "tenant-2", name: "남의", deleted_at: null },
      ],
      f,
    );
  kit.state.rows.classes = (f) =>
    matchRows(
      [
        {
          id: "c-a1",
          tenant_id: "tenant-1",
          school_year: 2026,
          group_id: "g-a",
        },
        {
          id: "c-a2",
          tenant_id: "tenant-1",
          school_year: 2026,
          group_id: "g-a",
        },
        {
          id: "c-old",
          tenant_id: "tenant-1",
          school_year: 2025,
          group_id: "g-b",
        },
        {
          id: "c-none",
          tenant_id: "tenant-1",
          school_year: 2026,
          group_id: null,
        },
      ],
      f,
    );
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        enrollment("c-a1"),
        enrollment("c-a1"),
        enrollment("c-a2"),
        enrollment("c-a2", { status: "graduated" }),
        enrollment("c-old", { school_year: 2025 }),
        enrollment("c-none"),
        enrollment(null),
      ],
      f,
    );
  withExtras([]);
});

describe("GET /api/console/groups", () => {
  test("lists the tenant's live groups by name with the active students in this year's classes", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(groupsResponseSchema.safeParse(r.body).success).toBe(true);
    expect(r.body).toEqual({
      groups: [
        { id: "g-a", name: "A레벨", studentCount: 3 },
        { id: "g-b", name: "B레벨", studentCount: 0 },
      ],
    });
  });

  test("counts a student whose only link to the group is an extra class", async () => {
    // s-6 is a primary student of the ungrouped class c-none
    withExtras([extra("s-6", "c-a1")]);

    const r = await get();

    expect(r.body).toEqual({
      groups: [
        { id: "g-a", name: "A레벨", studentCount: 4 },
        { id: "g-b", name: "B레벨", studentCount: 0 },
      ],
    });
  });

  test("counts a student once when the primary and an extra class are in the same group", async () => {
    // s-1 is primary in c-a1; the extra c-a2 is the same group
    withExtras([extra("s-1", "c-a2")]);

    const r = await get();

    expect(r.body).toMatchObject({
      groups: [{ id: "g-a", studentCount: 3 }, { id: "g-b" }],
    });
  });

  test("counts a student in each group when the primary and the extra class are in different groups", async () => {
    kit.state.rows.classes = (f) =>
      matchRows(
        [
          {
            id: "c-a1",
            tenant_id: "tenant-1",
            school_year: 2026,
            group_id: "g-a",
          },
          {
            id: "c-b1",
            tenant_id: "tenant-1",
            school_year: 2026,
            group_id: "g-b",
          },
        ],
        f,
      );
    kit.state.rows.student_enrollments = (f) =>
      matchRows([enrollment("c-a1"), enrollment("c-b1")], f);
    withExtras([extra("s-1", "c-b1")]);

    const r = await get();

    expect(r.body).toEqual({
      groups: [
        { id: "g-a", name: "A레벨", studentCount: 1 },
        { id: "g-b", name: "B레벨", studentCount: 2 },
      ],
    });
  });

  test("ignores extra classes of inactive students and of other years", async () => {
    // s-4 graduated, s-5 is a 2025 row
    withExtras([
      extra("s-4", "c-a1"),
      extra("s-5", "c-a1", { school_year: 2025 }),
      extra("s-6", "c-a1", { tenant_id: "tenant-2" }),
    ]);

    const r = await get();

    expect(r.body).toMatchObject({
      groups: [{ id: "g-a", studentCount: 3 }, { id: "g-b" }],
    });
  });

  test("reads extra classes ordered by student then class, never by the missing id column", async () => {
    await get();

    expect(
      kit.state.orders
        .filter((o) => o.table === "student_extra_classes")
        .map((o) => o.column),
    ).toEqual(["student_id", "class_id"]);
  });

  test("a homeroom teacher is refused (403)", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-a1"],
    });
    expect((await get()).status).toBe(403);
  });
});
