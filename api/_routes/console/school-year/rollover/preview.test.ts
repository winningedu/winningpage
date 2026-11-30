// POST /api/console/school-year/rollover/preview 계약 검증(W11 ③ 미리보기). 읽기만 하고 아무것도 쓰지 않는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { previewResponseSchema } from "../../../../../shared/console/school-year/rollover/preview.js";
import { callRoute } from "../../../../_lib/adminRoute.testkit.js";
import type { KitState } from "../../../../_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
  schoolAdminActor,
} from "../../../../_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("../../../../_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../../_lib/supabaseAdmin.js")
  >()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "../../../app.js";

const post = (body: unknown) =>
  callRoute(
    { app, path: "/api/console/school-year/rollover/preview" },
    { method: "POST", body },
  );

// 2027-03-05 KST 는 2027학년도다. 기관(2026)은 달력보다 뒤라 넘기기 방식이다.
const rolloverDay = () =>
  vi.setSystemTime(new Date("2027-03-05T00:00:00+09:00"));

const enrollment = (over: Record<string, unknown>) => ({
  tenant_id: "tenant-1",
  school_year: 2026,
  status: "active",
  ...over,
});

afterEach(() => {
  vi.useRealTimers();
});

// 이름 가림은 사이트가 정한다. 가린 이름을 검증하는 이 파일은 스쿨멘토로 고정한다.
afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
  vi.useFakeTimers({ toFake: ["Date"] });
  rolloverDay();
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.tenants = () => ({
    school_year: 2026,
    time_zone: "Asia/Seoul",
    org_type: "학원",
  });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        enrollment({
          student_id: "s1",
          grade: "고1",
          class_id: "c-4",
          number: 7,
          version: 3,
        }),
        enrollment({
          student_id: "s2",
          grade: "고1",
          class_id: "c-4",
          number: 8,
        }),
        enrollment({
          student_id: "s3",
          grade: "고3",
          class_id: "c-3",
          number: 1,
        }),
        enrollment({
          student_id: "s4",
          grade: "고2",
          class_id: null,
          number: null,
        }),
        enrollment({
          student_id: "s5",
          grade: "고1",
          class_id: "c-4",
          number: 9,
          status: "graduated",
        }),
        enrollment({
          student_id: "s6",
          tenant_id: "tenant-2",
          grade: "고1",
          class_id: "c-x",
          number: 1,
        }),
      ],
      f,
    );
  kit.state.rows.classes = (f) =>
    matchRows(
      [
        {
          id: "c-4",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고1",
          group_id: "g-a",
          name: "4",
        },
        {
          id: "c-3",
          tenant_id: "tenant-1",
          school_year: 2026,
          grade: "고3",
          group_id: null,
          name: "3",
        },
        {
          id: "c-next",
          tenant_id: "tenant-1",
          school_year: 2027,
          grade: "고2",
          group_id: "g-a",
          name: "3",
        },
      ],
      f,
    );
  kit.state.rows.class_groups = (f) =>
    matchRows(
      [{ id: "g-a", tenant_id: "tenant-1", name: "A레벨", deleted_at: null }],
      f,
    );
  kit.state.rows.teacher_class_assignments = (f) =>
    matchRows([{ tenant_id: "tenant-1", class_id: "c-next" }], f);
  kit.state.rows.profiles = (f) =>
    matchRows(
      [
        { id: "s1", name: "김하늘" },
        { id: "s2", name: "윤하린" },
        { id: "s3", name: "박서준" },
        { id: "s4", name: "이도윤" },
      ],
      f,
    );
});

const TEXT = [
  "이름\t기존 학년그룹\t그룹\t반\t번호\t새 학년그룹\t그룹\t반\t번호",
  "김하늘\t고1\tA레벨\t4\t7\t고2\tA레벨\t3\t1",
  "윤하린\t고1\tA레벨\t4\t8\t고2\tA레벨\t5\t2",
  "박서준\t고3\t없음\t3\t1\t\t\t\t",
  "없는사람\t고1\t\t4\t1\t고2\t\t3\t1",
].join("\n");

describe("POST /api/console/school-year/rollover/preview", () => {
  test("matches pasted rows to current students, masks names, and returns the rows, the apply list and the summary", async () => {
    const r = await post({ toYear: 2027, text: TEXT });

    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(previewResponseSchema.safeParse(r.body).success).toBe(true);
    expect(r.body).toEqual({
      rows: [
        {
          line: 2,
          displayName: "김*늘",
          from: { grade: "고1", groupName: "A레벨", className: "4", number: 7 },
          to: { grade: "고2", groupName: "A레벨", className: "3", number: 1 },
          studentId: "s1",
          result: "applied",
        },
        {
          line: 3,
          displayName: "윤*린",
          from: { grade: "고1", groupName: "A레벨", className: "4", number: 8 },
          to: { grade: "고2", groupName: "A레벨", className: "5", number: 2 },
          studentId: "s2",
          result: "no_homeroom",
        },
        {
          line: 4,
          displayName: "박*준",
          from: { grade: "고3", groupName: null, className: "3", number: 1 },
          to: null,
          studentId: "s3",
          result: "graduating",
        },
        {
          line: 5,
          displayName: "없*사람",
          from: null,
          to: null,
          studentId: null,
          result: "student_not_found",
        },
      ],
      pendingRows: [
        {
          name: "없는사람",
          grade: "고2",
          groupId: null,
          className: "3",
          number: 1,
        },
      ],
      summary: { graduate: 1, promote: 3, waiting: 1 },
      applyRows: [
        { studentId: "s1", groupId: "g-a", className: "3", number: 1 },
        { studentId: "s2", groupId: "g-a", className: "5", number: 2 },
      ],
    });
  });

  test("a 3학년 line is a format_error with the grade reason and is neither applied nor stored", async () => {
    const r = await post({
      toYear: 2027,
      text: "김하늘\t3학년\tA레벨\t4\t7\t고2\tA레벨\t3\t1",
    });

    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      rows: [{ line: 1, result: "format_error", reasons: ["grade"] }],
      applyRows: [],
      pendingRows: [],
    });
  });

  describe("mixed-grade class (다학년)", () => {
    const MIXED_CLASS = {
      id: "c-mix",
      tenant_id: "tenant-1",
      school_year: 2027,
      grade: null,
      group_id: null,
      name: "다",
    };
    const MIXED_TEXT = "김하늘\t고1\tA레벨\t4\t7\t다학년\t\t다\t1";

    beforeEach(() => {
      const baseClasses = kit.state.rows.classes;
      kit.state.rows.classes = (f) => [
        ...((baseClasses?.(f) ?? []) as unknown[]),
        ...matchRows([MIXED_CLASS], f),
      ];
      kit.state.rows.teacher_class_assignments = (f) =>
        matchRows(
          [
            { tenant_id: "tenant-1", class_id: "c-next" },
            { tenant_id: "tenant-1", class_id: "c-mix" },
          ],
          f,
        );
    });

    test("a non-grade new grade cell targets the mixed class: the student moves up a grade, the slot says mixed, and the homeroom is looked up without a grade", async () => {
      const r = await post({ toYear: 2027, text: MIXED_TEXT });

      expect(r.body).toMatchObject({
        rows: [
          {
            studentId: "s1",
            result: "applied",
            to: { grade: null, mixed: true, className: "다", number: 1 },
          },
        ],
        applyRows: [
          {
            studentId: "s1",
            groupId: null,
            className: "다",
            number: 1,
            mixed: true,
          },
        ],
      });
    });

    test("a grade line into a class that already exists as mixed becomes a mixed line", async () => {
      const r = await post({
        toYear: 2027,
        text: "김하늘\t고1\tA레벨\t4\t7\t고2\t\t다\t1",
      });

      expect(r.body).toMatchObject({
        applyRows: [{ studentId: "s1", className: "다", mixed: true }],
      });
    });

    test("R5: a class that is mixed this year stays one mixed class next year when the roster targets the same group and name with a real new grade", async () => {
      const baseClasses = kit.state.rows.classes;
      kit.state.rows.classes = (f) => [
        ...((baseClasses?.(f) ?? []) as unknown[]),
        ...matchRows(
          [
            {
              id: "c-mix-now",
              tenant_id: "tenant-1",
              school_year: 2026,
              grade: null,
              group_id: null,
              name: "혼",
            },
          ],
          f,
        ),
      ];

      const r = await post({
        toYear: 2027,
        text: "김하늘\t고1\tA레벨\t4\t7\t고2\t\t혼\t1",
      });

      expect(r.body).toMatchObject({
        applyRows: [{ studentId: "s1", className: "혼", mixed: true }],
        rows: [{ to: { grade: null, mixed: true } }],
      });
    });

    test("a 다학년 line into a name that already exists as a graded class of the target year is a check, but a real grade line goes on as graded", async () => {
      // c-next(고2, A레벨 그룹, 이름 3)가 새 학년도의 학년 학급이다.
      const mixedText = "김하늘\t고1\tA레벨\t4\t7\t다학년\tA레벨\t3\t1";
      const gradedText = "김하늘\t고1\tA레벨\t4\t7\t고2\tA레벨\t3\t1";

      const mixed = await post({ toYear: 2027, text: mixedText });
      const graded = await post({ toYear: 2027, text: gradedText });

      expect(mixed.body).toMatchObject({
        rows: [{ result: "check_target" }],
        applyRows: [],
      });
      expect(graded.body).toMatchObject({
        applyRows: [{ studentId: "s1", className: "3" }],
      });
    });

    test("a class that is mixed this year but whose name exists as a graded class next year is not treated as mixed", async () => {
      const baseClasses = kit.state.rows.classes;
      kit.state.rows.classes = (f) => [
        ...((baseClasses?.(f) ?? []) as unknown[]),
        ...matchRows(
          [
            {
              id: "c-mix-now",
              tenant_id: "tenant-1",
              school_year: 2026,
              grade: null,
              group_id: "g-a",
              name: "3",
            },
          ],
          f,
        ),
      ];

      const r = await post({
        toYear: 2027,
        text: "김하늘\t고1\tA레벨\t4\t7\t고2\tA레벨\t3\t1",
      });

      expect(r.body).toMatchObject({ applyRows: [{ studentId: "s1" }] });
      expect(
        (r.body as { applyRows: Record<string, unknown>[] }).applyRows[0],
      ).not.toHaveProperty("mixed");
    });

    test("R6: the student's current class being mixed is passed on, so staying in it is not a class change", async () => {
      vi.setSystemTime(new Date("2026-11-13T12:00:00+09:00"));
      const baseClasses = kit.state.rows.classes;
      kit.state.rows.classes = (f) => [
        ...((baseClasses?.(f) ?? []) as unknown[]),
        ...matchRows(
          [
            {
              id: "c-mix-4",
              tenant_id: "tenant-1",
              school_year: 2026,
              grade: null,
              group_id: "g-a",
              name: "4",
            },
          ],
          f,
        ),
      ];
      const baseEnrollments = kit.state.rows.student_enrollments;
      kit.state.rows.student_enrollments = (f) =>
        ((baseEnrollments?.(f) ?? []) as Record<string, unknown>[]).map((e) =>
          e.student_id === "s1" ? { ...e, class_id: "c-mix-4" } : e,
        );

      const r = await post({
        toYear: 2026,
        text: "김하늘\t고1\tA레벨\t4\t7\t고1\tA레벨\t4\t9",
      });

      expect(r.body).toMatchObject({ rows: [{ result: "no_homeroom" }] });
    });

    test("a school tenant never sees mixed classes: the same text is a format error", async () => {
      kit.state.rows.tenants = () => ({
        school_year: 2026,
        time_zone: "Asia/Seoul",
        org_type: "학교",
      });

      const r = await post({ toYear: 2027, text: MIXED_TEXT });

      expect(r.body).toMatchObject({
        rows: [{ result: "format_error", reasons: ["grade"] }],
        applyRows: [],
      });
      expect(JSON.stringify(r.body)).not.toContain("mixed");
    });
  });

  describe("mid-year (the tenant is already at the calendar school year)", () => {
    beforeEach(() => {
      vi.setSystemTime(new Date("2026-11-13T12:00:00+09:00"));
    });

    const MIDYEAR_TEXT = [
      "김하늘\t고1\tA레벨\t4\t7\t고1\tA레벨\t5\t2",
      "없는사람\t고1\t\t4\t1\t\t\t\t",
    ].join("\n");

    test("the year to ask for is the tenant's own year: grade stays, only the class slot changes, the version rides along, and the missing person is a pending row", async () => {
      const r = await post({ toYear: 2026, text: MIDYEAR_TEXT });

      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({
        rows: [
          {
            studentId: "s1",
            from: { grade: "고1" },
            result: "class_changed",
            to: { grade: "고1", groupName: "A레벨", className: "5", number: 2 },
          },
          { studentId: null, result: "student_not_found" },
        ],
        applyRows: [
          {
            studentId: "s1",
            groupId: "g-a",
            className: "5",
            number: 2,
            version: 3,
          },
        ],
        pendingRows: [
          {
            name: "없는사람",
            grade: "고1",
            groupId: null,
            className: "4",
            number: 1,
          },
        ],
        summary: { graduate: 0, promote: 0, waiting: 0 },
      });
    });

    test("the next year is refused here, and the tenant's own year is refused while a rollover is due", async () => {
      expect(await post({ toYear: 2027, text: MIDYEAR_TEXT })).toMatchObject({
        status: 400,
        body: { code: "BAD_REQUEST" },
      });
      rolloverDay();
      expect(await post({ toYear: 2026, text: MIDYEAR_TEXT })).toMatchObject({
        status: 400,
        body: { code: "BAD_REQUEST" },
      });
    });
  });

  test("reads only: no inserts, updates or rpc besides the actor lookup", async () => {
    await post({ toYear: 2027, text: TEXT });

    expect(kit.state.inserts).toEqual([]);
    expect(kit.state.updates).toEqual([]);
    expect(kit.state.events.filter((e) => e.startsWith("rpc:"))).toEqual([
      "rpc:fn_console_actor",
    ]);
  });

  test("a homeroom teacher is refused (403)", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-4"],
    });
    expect((await post({ toYear: 2027, text: TEXT })).status).toBe(403);
  });

  test.each([
    ["no text", { toYear: 2027 }],
    ["text not a string", { toYear: 2027, text: 3 }],
    ["no toYear", { text: TEXT }],
  ])("%s is a 400 VALIDATION_FAILED", async (_n, body) => {
    expect(await post(body)).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_FAILED" },
    });
  });

  test.each([
    ["empty text", { toYear: 2027, text: "  \n " }],
    [
      "a toYear that is not the tenant's next year",
      { toYear: 2028, text: TEXT },
    ],
    ["too many rows", { toYear: 2027, text: "김하늘,,,,\n".repeat(3001) }],
  ])("%s is a 400 with the old code and text", async (_n, body) => {
    expect(await post(body)).toMatchObject({
      status: 400,
      body: { code: "BAD_REQUEST", detail: "입력 값을 확인해 주세요." },
    });
  });
});
