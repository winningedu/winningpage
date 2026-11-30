// POST /api/console/enrollment-requests/decide 계약 검증.
// 승인자 판정(도착 학급 담임, 없으면 학교 관리자나 대행)은 fn_decide_enrollment_change 가 한다. 여기서는 위임과 매핑, 로그를 본다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { decideResponseSchema } from "../../../../shared/console/enrollment-requests/decide.js";
import { callRoute } from "../../../_lib/adminRoute.testkit.js";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  actor: {} as Record<string, unknown>,
  changes: [] as Row[],
  tables: {} as Record<string, Row[]>,
  decideResult: { data: "applied", error: null } as {
    data: unknown;
    error: unknown;
  },
  logError: null as unknown,
  /** 읽기 순서 검사용: maybeSingle 로 시작한 테이블과, profiles 읽기를 쥐고 있는 deferred. */
  started: [] as string[],
  profileGate: null as Promise<void> | null,
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  inserts: [] as { table: string; row: Row }[],
}));

vi.mock("../../../_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../_lib/supabaseAdmin.js")>()),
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
      if (name === "fn_decide_enrollment_change") {
        return Promise.resolve(state.decideResult);
      }
      return Promise.resolve({ data: null, error: null });
    },
    from: (table: string) => {
      const filters: ((row: Row) => boolean)[] = [];
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters.push((r) => String(r[col]) === String(val));
          return chain;
        },
        maybeSingle: async () => {
          state.started.push(table);
          if (table === "profiles") await state.profileGate;
          return {
            data:
              table === "enrollment_changes"
                ? (state.changes.find((r) => filters.every((f) => f(r))) ??
                  null)
                : table === "teachers"
                  ? { login_id: "SM123456" }
                  : ((state.tables[table] ?? []).find((r) =>
                      filters.every((f) => f(r)),
                    ) ?? null),
            error: null,
          };
        },
        insert: (row: Row) => {
          state.inserts.push({ table, row });
          return Promise.resolve({ error: state.logError });
        },
      };
      return chain;
    },
  }),
}));

import { app } from "../../app.js";

const post = (body: unknown) =>
  callRoute(
    { app, path: "/api/console/enrollment-requests/decide" },
    { method: "POST", body },
  );

const HOMEROOM = {
  kind: "homeroom",
  tenant_id: "tenant-1",
  teacher_id: "teacher-1",
  class_ids: ["class-A"],
  proxy_session_id: null,
  must_change_password: false,
};

function decideCall() {
  return state.rpcCalls.find((c) => c.name === "fn_decide_enrollment_change");
}

// 이름 가림은 사이트가 정한다. 가린 이름을 검증하는 이 파일은 스쿨멘토로 고정한다.
afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv("SITE", "schoolmentor");
  state.actor = HOMEROOM;
  state.changes = [
    {
      id: "chg-1",
      tenant_id: "tenant-1",
      student_id: "student-1",
      to_grade: "고2",
      to_class_id: "class-A",
      to_number: 7,
    },
    { id: "chg-other", tenant_id: "tenant-2", student_id: "student-9" },
  ];
  state.tables = {
    classes: [
      {
        id: "class-A",
        tenant_id: "tenant-1",
        grade: "고2",
        group_id: "group-1",
        name: "3",
      },
    ],
    class_groups: [{ id: "group-1", tenant_id: "tenant-1", name: "A레벨" }],
    profiles: [{ id: "student-1", name: "김하늘" }],
  };
  state.decideResult = { data: "applied", error: null };
  state.logError = null;
  state.started = [];
  state.profileGate = null;
  state.rpcCalls = [];
  state.inserts = [];
});

describe("POST /api/console/enrollment-requests/decide", () => {
  test("approve calls the RPC with the signed-in actor and logs the decision", async () => {
    const result = await post({ changeId: "chg-1", approve: true });

    expect(result).toMatchObject({ status: 200 });
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.body).toEqual({
      status: "applied",
      studentName: "김하늘",
      to: { grade: "고2", groupName: "A레벨", className: "3", number: 7 },
    });
    expect(decideResponseSchema.safeParse(result.body).success).toBe(true);
    expect(decideCall()?.args).toEqual({
      p_change_id: "chg-1",
      p_approve: true,
      p_reject_reason: null,
      p_actor: "user-1",
    });
    expect(
      state.inserts.find((i) => i.table === "admin_access_logs")?.row,
    ).toMatchObject({
      action: "update",
      resource_key: "enrollmentRequest",
      target_id: "chg-1",
      tenant_id: "tenant-1",
      teacher_id: "teacher-1",
      meta: { decision: "applied", studentId: "student-1" },
    });
  });

  test("a school admin gets the student name masked for the toast", async () => {
    state.actor = { ...HOMEROOM, kind: "school_admin", class_ids: [] };

    const result = await post({ changeId: "chg-1", approve: true });

    expect(result.body).toMatchObject({ studentName: "김*늘" });
  });

  test("a taken number returns the holder of the number the request wanted, masked for a school admin (decision 30)", async () => {
    state.decideResult = {
      data: null,
      error: { code: "WC077", details: "윤하린" },
    };
    const holder = { grade: "고2", className: "3", number: 7 };

    expect(await post({ changeId: "chg-1", approve: true })).toMatchObject({
      status: 409,
      body: {
        code: "NUMBER_TAKEN",
        detail: "이미 사용 중인 번호예요.",
        occupant: { ...holder, displayName: "윤하린" },
      },
    });

    state.actor = { ...HOMEROOM, kind: "school_admin", class_ids: [] };
    expect(await post({ changeId: "chg-1", approve: true })).toMatchObject({
      body: { occupant: { ...holder, displayName: "윤*린" } },
    });
  });

  test("reject passes the reason through and logs it", async () => {
    state.decideResult = { data: "rejected", error: null };

    const result = await post({
      changeId: "chg-1",
      approve: false,
      rejectReason: "번호가 맞지 않아요",
    });

    expect(result.body).toMatchObject({ status: "rejected" });
    expect(decideCall()?.args.p_reject_reason).toBe("번호가 맞지 않아요");
    expect(
      state.inserts.find((i) => i.table === "admin_access_logs")?.row,
    ).toMatchObject({ reason: "번호가 맞지 않아요" });
  });

  test("a request of another tenant or a missing one is 404 without calling the RPC", async () => {
    for (const changeId of ["chg-other", "ghost"]) {
      const result = await post({ changeId, approve: true });
      expect(result).toMatchObject({
        status: 404,
        body: {
          code: "REQUEST_NOT_FOUND",
          detail: "신청을 찾을 수 없거나 이미 처리됐어요.",
        },
      });
    }
    expect(decideCall()).toBeUndefined();
    expect(state.inserts).toEqual([]);
  });

  test.each([
    ["WC084", 403, "NOT_APPROVER"],
    ["WC083", 404, "REQUEST_NOT_FOUND"],
    ["WC078", 409, "VERSION_CONFLICT"],
    ["WC077", 409, "NUMBER_TAKEN"],
    ["WC085", 400, "REJECT_REASON_REQUIRED"],
  ])("%s maps to %i %s and nothing is logged", async (pgCode, status, code) => {
    state.decideResult = { data: null, error: { code: pgCode } };

    const result = await post({ changeId: "chg-1", approve: false });

    expect(result).toMatchObject({ status, body: { code } });
    expect(state.inserts).toEqual([]);
  });

  test.each([
    ["no change id", { approve: true }],
    ["approve not boolean", { changeId: "chg-1", approve: "yes" }],
    [
      "reason not a string",
      { changeId: "chg-1", approve: false, rejectReason: 3 },
    ],
  ])("%s is a 400", async (_name, body) => {
    expect(await post(body)).toMatchObject({
      status: 400,
      body: { code: "VALIDATION_FAILED" },
    });
    expect(decideCall()).toBeUndefined();
  });

  test("a failed audit write fails the request (500)", async () => {
    state.logError = { message: "db down" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post({ changeId: "chg-1", approve: true })).status).toBe(500);
  });
});

describe("POST /api/console/enrollment-requests/decide read order", () => {
  test("the student name read and the slot label read start together, before the decision runs", async () => {
    let release: () => void = () => {};
    state.profileGate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const response = post({ changeId: "chg-1", approve: true });

    await vi.waitFor(() => {
      expect(state.started).toEqual(
        expect.arrayContaining(["profiles", "classes"]),
      );
    });
    expect(decideCall()).toBeUndefined();
    release();
    expect(await response).toMatchObject({
      status: 200,
      body: { studentName: "김하늘" },
    });
  });
});
