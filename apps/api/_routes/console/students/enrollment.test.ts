// PATCH /api/console/students/enrollment 계약 검증.
// 관리자 클라이언트는 createSupabaseAdmin 모킹으로 바꿔 끼우고, 조회는 eq/in 필터를 실제로 적용하는 메모리 표로 흉내 낸다.

import { ENROLLMENT_GRADES } from "@winning/core/console/enrollmentInput.js";
import {
  enrollmentGradeSchema,
  enrollmentResponseSchema,
} from "@winning/shared/console/students/enrollment.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  actor: {} as Record<string, unknown>,
  tables: {} as Record<string, Row[]>,
  updateResult: {
    data: [{ enrollment_id: "enr-1", version: 4 }],
    error: null,
  } as {
    data: unknown;
    error: unknown;
  },
  logError: null as unknown,
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  inserts: [] as { table: string; row: Row }[],
}));

const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "user-1", email: "t@example.com" } },
        error: null,
      }),
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ name, args });
      if (name === "fn_console_actor") {
        return Promise.resolve({ data: [state.actor], error: null });
      }
      if (name === "fn_enrollment_update") {
        return Promise.resolve(state.updateResult);
      }
      return Promise.resolve({ data: null, error: null });
    },
    from: (table: string) => {
      const filters: ((row: Row) => boolean)[] = [];
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          // PostgREST 는 숫자 열도 문자열 값으로 비교한다.
          filters.push((r) => String(r[col]) === String(val));
          return chain;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push((r) => vals.includes(r[col]));
          return chain;
        },
        is: (col: string, val: unknown) => {
          filters.push((r) => r[col] === val);
          return chain;
        },
        // 여러 행 읽기는 빌더를 그대로 await 한다.
        // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더 thenable 모킹
        then: (resolve: (v: unknown) => unknown) =>
          resolve({
            data: (state.tables[table] ?? []).filter((r) =>
              filters.every((f) => f(r)),
            ),
            error: null,
          }),
        maybeSingle: () =>
          Promise.resolve({
            data:
              (state.tables[table] ?? []).find((r) =>
                filters.every((f) => f(r)),
              ) ?? null,
            error: null,
          }),
        insert: (row: Row) => {
          state.inserts.push({ table, row });
          return Promise.resolve({ error: state.logError });
        },
      };
      return chain;
    },
  }),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/console/students/enrollment" };
const patch = (body: unknown) => callRoute(route, { method: "PATCH", body });

const HOMEROOM = {
  kind: "homeroom",
  tenant_id: "tenant-1",
  teacher_id: "teacher-1",
  class_ids: ["class-A", "class-B"],
  proxy_session_id: null,
  must_change_password: false,
};
const SCHOOL_ADMIN = {
  ...HOMEROOM,
  kind: "school_admin",
  teacher_id: "teacher-9",
  class_ids: [],
};

const BODY = {
  studentId: "student-1",
  expectedVersion: 3,
  grade: "고2",
  classId: "class-B",
  number: 7,
  reason: "class_change",
};

function updateCall() {
  return state.rpcCalls.find((c) => c.name === "fn_enrollment_update");
}

// 이름 가림은 사이트가 정한다. 가린 이름을 검증하는 이 파일은 스쿨멘토로 고정한다.
afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
  state.actor = HOMEROOM;
  state.tables = {
    tenants: [{ id: "tenant-1", school_year: 2026 }],
    classes: [
      { id: "class-B", tenant_id: "tenant-1", grade: "고2", name: "3" },
    ],
    teachers: [{ id: "teacher-1", login_id: "SM123456" }],
    student_enrollments: [
      {
        student_id: "student-1",
        tenant_id: "tenant-1",
        school_year: 2026,
        class_id: "class-A",
        version: 3,
      },
      {
        student_id: "student-2",
        tenant_id: "tenant-1",
        school_year: 2026,
        class_id: "class-Z",
        version: 1,
      },
      {
        student_id: "student-3",
        tenant_id: "tenant-1",
        school_year: 2026,
        class_id: null,
        version: 1,
      },
      {
        student_id: "student-4",
        tenant_id: "tenant-2",
        school_year: 2026,
        class_id: "class-Q",
        version: 1,
      },
      {
        student_id: "student-5",
        tenant_id: "tenant-1",
        school_year: 2026,
        class_id: "class-Z",
        grade: null,
        version: 1,
      },
      {
        student_id: "student-6",
        tenant_id: "tenant-2",
        school_year: 2026,
        class_id: null,
        version: 1,
      },
    ],
  };
  state.updateResult = {
    data: [{ enrollment_id: "enr-1", version: 4 }],
    error: null,
  };
  state.logError = null;
  state.rpcCalls = [];
  state.inserts = [];
});

describe("the request schema", () => {
  test("its grade list is the server's enrollment grade list", () => {
    expect(enrollmentGradeSchema.options).toEqual([...ENROLLMENT_GRADES]);
  });
});

describe("PATCH /api/console/students/enrollment", () => {
  test("homeroom edits an own-class student as homeroom_edit and the change is logged", async () => {
    const result = await patch(BODY);

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ enrollmentId: "enr-1", version: 4 });
    expect(enrollmentResponseSchema.safeParse(result.body).success).toBe(true);
    expect(updateCall()?.args).toEqual({
      p_student: "student-1",
      p_expected_version: 3,
      p_to_grade: "고2",
      p_to_class_id: "class-B",
      p_to_number: 7,
      p_kind: "homeroom_edit",
      p_reason: "class_change",
      p_apply_year: null,
      p_actor: "user-1",
      p_tenant: "tenant-1",
      p_allowed_class_ids: ["class-A", "class-B"],
    });
    const log = state.inserts.find((i) => i.table === "admin_access_logs")?.row;
    expect(log).toMatchObject({
      action: "update",
      resource_key: "studentEnrollment",
      target_id: "student-1",
      tenant_id: "tenant-1",
      actor_kind: "teacher",
      teacher_id: "teacher-1",
    });
  });

  test("ADM-007: 반을 바꾸면 N-13 알림톡을 보내되 벤더 응답을 기다리지 않고 감사 기록을 남긴다", async () => {
    outbound.fetch.mockReset().mockReturnValue(new Promise(() => {}));
    vi.stubEnv("ALIGO_CHANNEL", "");
    vi.stubEnv("ALIGO_DRY_RUN", "");
    vi.stubEnv("ALIGO_SENDER_KEY", "sender-key");
    vi.stubEnv("ALIGO_TPL_PREMIUM_CONSULTANT_CHANGED", "tpl-changed");
    Object.assign(state.tables, {
      enrollment_changes: [
        {
          id: "change-1",
          student_id: "student-1",
          tenant_id: "tenant-1",
          school_year: 2026,
          to_class_id: "class-B",
          base_version: 3,
          status: "applied",
        },
      ],
      premium_notifications: [
        {
          recipient_id: "student-1",
          student_id: "student-1",
          designation_id: "d1",
          notification_id: "N-13",
          event_key: "N-13:student-1:change-1",
        },
      ],
      profiles: [{ id: "student-1", name: "김학생" }],
      premium_designations: [{ id: "d1", phone: "01000000001" }],
      teacher_class_assignments: [
        { class_id: "class-B", teacher_id: "teacher-2" },
      ],
    });
    state.tables.teachers?.push({
      id: "teacher-2",
      name: "박담임",
      deleted_at: null,
    });

    expect((await patch(BODY)).status).toBe(200);
    expect(
      state.inserts.find((i) => i.table === "admin_access_logs"),
    ).toBeDefined();
    await vi.waitFor(() => expect(outbound.fetch).toHaveBeenCalledTimes(1));
    const sent = new URLSearchParams(outbound.fetch.mock.calls[0]?.[1].body);
    expect(sent.get("receiver_1")).toBe("01000000001");
    expect(sent.get("tpl_code")).toBe("tpl-changed");
    expect(sent.get("message_1")).toContain("김학생 학생의");
    expect(sent.get("message_1")).toContain("박담임 컨설턴트로");
  });

  test("ADM-007: 프리미엄 기관의 학년 없는 반 변경도 fn_enrollment_update 를 부른다", async () => {
    state.actor = SCHOOL_ADMIN;
    state.tables.tenants = [
      { id: "tenant-1", school_year: 2026, product_kind: "프리미엄" },
    ];

    const result = await patch({ ...BODY, grade: null, number: null });

    expect(result.status).toBe(200);
    expect(updateCall()?.args).toMatchObject({
      p_to_grade: null,
      p_to_class_id: "class-B",
      p_kind: "admin_direct",
    });
  });

  test("reason auto is accepted and passed to the RPC (decision 31)", async () => {
    const result = await patch({ ...BODY, reason: "auto" });

    expect(result.status).toBe(200);
    expect(updateCall()?.args.p_reason).toBe("auto");
  });

  test("homeroom cannot edit a student outside own classes, other tenant, or another teacher's class (404, no RPC, no log)", async () => {
    for (const studentId of ["student-2", "student-4", "student-5", "ghost"]) {
      state.rpcCalls = [];
      const result = await patch({ ...BODY, studentId });
      expect(result.status).toBe(404);
      expect(result.body).toMatchObject({
        code: "NOT_FOUND",
        detail: "대상을 찾을 수 없습니다.",
      });
      expect(updateCall()).toBeUndefined();
    }
    expect(state.inserts).toEqual([]);
  });

  test("a homeroom whose only link is the student's extra class is refused (404, no RPC, no log), an admin still edits", async () => {
    state.tables.student_enrollments?.push({
      student_id: "student-7",
      tenant_id: "tenant-1",
      school_year: 2026,
      class_id: "class-Z",
      version: 1,
    });
    state.tables.student_extra_classes = [
      {
        tenant_id: "tenant-1",
        student_id: "student-7",
        school_year: 2026,
        class_id: "class-A",
      },
    ];
    const body = { ...BODY, studentId: "student-7", expectedVersion: 1 };

    const refused = await patch(body);

    expect(refused.status).toBe(404);
    expect(updateCall()).toBeUndefined();
    expect(state.inserts).toEqual([]);

    state.actor = SCHOOL_ADMIN;
    expect((await patch(body)).status).toBe(200);
    expect(updateCall()).toBeDefined();
  });

  test("homeroom cannot move a student into a class outside own classes (404, no RPC, no log)", async () => {
    const result = await patch({ ...BODY, classId: "class-Z" });

    expect(result.status).toBe(404);
    expect(result.body).toMatchObject({
      code: "NOT_FOUND",
      detail: "대상을 찾을 수 없습니다.",
    });
    expect(updateCall()).toBeUndefined();
    expect(state.inserts).toEqual([]);
  });

  test("homeroom assigns a class-less pool student into an own class as pool_assign and logs it", async () => {
    const result = await patch({
      ...BODY,
      studentId: "student-3",
      expectedVersion: 1,
    });

    expect(result.status).toBe(200);
    expect(updateCall()?.args).toMatchObject({
      p_student: "student-3",
      p_to_class_id: "class-B",
      p_kind: "pool_assign",
      p_tenant: "tenant-1",
      p_allowed_class_ids: ["class-A", "class-B"],
    });
    const log = state.inserts.find((i) => i.table === "admin_access_logs")?.row;
    expect(JSON.stringify(log)).toContain('"kind":"pool_assign"');
  });

  test("homeroom pool assign into another teacher's class or with no class is 404 (no RPC, no log)", async () => {
    for (const classId of ["class-Z", null]) {
      const result = await patch({
        ...BODY,
        studentId: "student-3",
        expectedVersion: 1,
        classId,
      });
      expect(result.status).toBe(404);
    }
    expect(updateCall()).toBeUndefined();
    expect(state.inserts).toEqual([]);
  });

  test("homeroom cannot pick up a pool student of another tenant (404)", async () => {
    const result = await patch({
      ...BODY,
      studentId: "student-6",
      expectedVersion: 1,
    });

    expect(result.status).toBe(404);
    expect(updateCall()).toBeUndefined();
  });

  test("school admin edits any student in the tenant, pool students as pool_assign, never other tenants", async () => {
    state.actor = SCHOOL_ADMIN;

    expect((await patch({ ...BODY, studentId: "student-2" })).status).toBe(200);
    expect(updateCall()?.args.p_kind).toBe("admin_direct");
    expect(updateCall()?.args).toMatchObject({
      p_tenant: "tenant-1",
      p_allowed_class_ids: null,
    });

    state.rpcCalls = [];
    expect(
      (await patch({ ...BODY, studentId: "student-3", expectedVersion: 1 }))
        .status,
    ).toBe(200);
    expect(updateCall()?.args.p_kind).toBe("pool_assign");

    expect((await patch({ ...BODY, studentId: "student-4" })).status).toBe(404);
  });

  test("applyYear selects that year's enrollment and is passed through", async () => {
    state.actor = SCHOOL_ADMIN;
    state.tables.student_enrollments?.push({
      student_id: "student-2",
      tenant_id: "tenant-1",
      school_year: 2027,
      class_id: null,
      version: 5,
    });

    const result = await patch({
      ...BODY,
      studentId: "student-2",
      applyYear: 2027,
      expectedVersion: 5,
    });

    expect(result.status).toBe(200);
    expect(updateCall()?.args).toMatchObject({
      p_apply_year: 2027,
      p_kind: "pool_assign",
    });
  });

  test("applyYear other than the current or next school year is a 400 before the RPC", async () => {
    state.actor = SCHOOL_ADMIN;
    for (const applyYear of [2025, 2028]) {
      const result = await patch({
        ...BODY,
        studentId: "student-2",
        applyYear,
      });
      expect(result.status).toBe(400);
      expect(result.body).toMatchObject({
        code: "BAD_REQUEST",
        detail: "입력 값을 확인해 주세요.",
      });
    }
    expect(updateCall()).toBeUndefined();
  });

  test("next year without an enrollment row still reaches the RPC, which creates it", async () => {
    state.actor = SCHOOL_ADMIN;

    const result = await patch({
      ...BODY,
      studentId: "student-2",
      applyYear: 2027,
      expectedVersion: 0,
    });

    expect(result.status).toBe(200);
    expect(updateCall()?.args).toMatchObject({
      p_apply_year: 2027,
      p_kind: "admin_direct",
    });
  });

  test("version conflict and number taken are 409 and nothing is logged", async () => {
    state.updateResult = { data: null, error: { code: "WC078" } };
    expect(await patch(BODY)).toMatchObject({
      status: 409,
      body: { code: "VERSION_CONFLICT" },
    });

    state.updateResult = { data: null, error: { code: "WC077" } };
    expect(await patch(BODY)).toMatchObject({
      status: 409,
      body: { code: "NUMBER_TAKEN" },
    });
    expect(state.inserts).toEqual([]);
  });

  test("number taken returns the holder, real name for a homeroom and masked for a school admin (decision 30)", async () => {
    state.updateResult = {
      data: null,
      error: { code: "WC077", details: "윤하린" },
    };
    const holder = { grade: "고2", className: "3", number: 7 };

    expect(await patch(BODY)).toMatchObject({
      status: 409,
      body: {
        code: "NUMBER_TAKEN",
        occupant: { ...holder, displayName: "윤하린" },
      },
    });

    state.actor = SCHOOL_ADMIN;
    expect(await patch(BODY)).toMatchObject({
      status: 409,
      body: { occupant: { ...holder, displayName: "윤*린" } },
    });
  });

  test("invalid class reference is 400 and an unknown RPC failure is 500", async () => {
    state.updateResult = { data: null, error: { code: "23503" } };
    expect((await patch(BODY)).status).toBe(400);

    state.updateResult = { data: null, error: { code: "XX000" } };
    expect((await patch(BODY)).status).toBe(500);
  });

  test.each([
    ["missing student", { ...BODY, studentId: "" }],
    ["version not an integer", { ...BODY, expectedVersion: "3" }],
    ["unknown grade", { ...BODY, grade: "고4" }],
    ["number out of range", { ...BODY, number: 100 }],
    ["unknown reason", { ...BODY, reason: "because" }],
    ["apply year not an integer", { ...BODY, applyYear: "2027" }],
  ])("%s is a 400 before any lookup", async (_name, body) => {
    const result = await patch(body);
    expect(result).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_FAILED" },
    });
    expect(updateCall()).toBeUndefined();
  });

  test("a failed audit write fails the request (500)", async () => {
    state.logError = { message: "db down" };
    expect((await patch(BODY)).status).toBe(500);
  });
});
