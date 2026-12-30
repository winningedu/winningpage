// 학생 계정 진입의 시작, 종료, 지금 열린 진입 읽기. 담임 컨설턴트만 쓴다.

import {
  premiumEntryCurrentResponseSchema,
  premiumEntryEndResponseSchema,
  premiumEntryResponseSchema,
} from "@winning/shared/premium/entry.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const STUDENT = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const SESSION = "3f2b8c1e-9d4a-4b6e-8a1c-0e5d7f9a2b3c";

const start = (body: unknown = { studentId: STUDENT, service: "심화탐구" }) =>
  callRoute(
    { app, path: "/api/console/entry/start" },
    { method: "POST", body, headers: { "x-forwarded-for": "203.0.113.7" } },
  );

let startArgs: Record<string, unknown>[];

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = {
    kind: "homeroom",
    tenant_id: "tenant-1",
    teacher_id: "t1",
    class_ids: ["c-A"],
    proxy_session_id: null,
    must_change_password: false,
  };
  const sessions = [
    {
      id: SESSION,
      consultant_id: "profile-1",
      student_id: STUDENT,
      service: "심화탐구",
      expires_at: "2026-12-24T17:00:00+00:00",
    },
  ];
  kit.state.rows.premium_entry_sessions = (filters) =>
    matchRows(sessions, filters)[0] ?? null;
  kit.state.rows.profiles = (filters) =>
    matchRows([{ id: STUDENT, name: "김서연" }], filters)[0] ?? null;
  startArgs = [];
  kit.state.rpc.fn_premium_entry_start = (args) => {
    startArgs.push(args);
    return { data: SESSION, error: null };
  };
});

describe("POST /api/console/entry/start", () => {
  test.each([
    ["42501", "premium_entry_not_allowed", 403, "FORBIDDEN"],
    ["WC190", "premium_invalid_input", 400, "VALIDATION_FAILED"],
  ])(
    "DB 가 거절하면(%s) %s 를 %i 로 답한다",
    async (code, message, status, problem) => {
      kit.state.rpc.fn_premium_entry_start = () => ({
        data: null,
        error: { code, message },
      });

      const r = await start();

      expect(r.status).toBe(status);
      expect(r.body).toMatchObject({ code: problem });
      expect(JSON.stringify(r.body)).not.toContain(message);
    },
  );

  test("진입을 열고 세션 번호, 학생 이름, 서비스, 끝나는 시각(UTC)을 준다", async () => {
    const r = await start();

    expect(r.status).toBe(200);
    expect(premiumEntryResponseSchema.parse(r.body)).toEqual({
      sessionId: SESSION,
      studentName: "김서연",
      service: "심화탐구",
      expiresAt: "2026-12-24T17:00:00.000Z",
    });
    expect(startArgs).toEqual([
      {
        p_consultant: "profile-1",
        p_ip: "203.0.113.7",
        p_student: STUDENT,
        p_service: "심화탐구",
      },
    ]);
    // 감사 기록은 DB 함수가 남긴다.
    expect(kit.state.inserts).toEqual([]);
  });

  test.each(["school_admin", "hq_proxy"])(
    "담임 컨설턴트가 아니면(%s) 403 이고 진입을 열지 않는다",
    async (kind) => {
      kit.state.actor.kind = kind;

      const r = await start();

      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ code: "FORBIDDEN" });
      expect(startArgs).toEqual([]);
    },
  );
});

const end = (body: unknown = { sessionId: SESSION }) =>
  callRoute(
    { app, path: "/api/console/entry/end" },
    { method: "POST", body, headers: { "x-forwarded-for": "203.0.113.7" } },
  );

describe("POST /api/console/entry/end", () => {
  let endArgs: Record<string, unknown>[];
  let openSession: string | null;

  beforeEach(() => {
    endArgs = [];
    openSession = SESSION;
    kit.state.rows.premium_entry_sessions = (filters) =>
      matchRows(
        openSession ? [{ id: openSession, consultant_id: "profile-1" }] : [],
        filters,
      )[0] ?? null;
    kit.state.rpc.fn_premium_entry_end = (args) => {
      endArgs.push(args);
      const closed = openSession;
      openSession = null;
      return { data: closed, error: null };
    };
  });

  test("열린 진입을 닫고, 다시 보내면 닫을 것이 없다고 답한다", async () => {
    const first = await end();
    const second = await end();

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(premiumEntryEndResponseSchema.parse(first.body)).toEqual({
      ended: true,
    });
    expect(second.body).toEqual({ ended: false });
    expect(endArgs[0]).toEqual({
      p_consultant: "profile-1",
      p_ip: "203.0.113.7",
    });
    expect(kit.state.inserts).toEqual([]);
  });

  test("지금 열린 진입이 보낸 것과 다르면 닫지 않고 false 다", async () => {
    // 다른 탭에서 새 진입을 연 뒤에 앞 탭이 나가기를 누른 경우다.
    openSession = "0f9e8d7c-6b5a-4d3c-8b2a-1a0b9c8d7e6f";

    const r = await end();

    expect([r.status, r.body]).toEqual([200, { ended: false }]);
    expect(endArgs).toEqual([]);
  });

  test.each([{}, { sessionId: "abc" }])(
    "진입 id 가 없거나 UUID 가 아니면(%j) 400 이고 닫지 않는다",
    async (body) => {
      expect((await end(body)).status).toBe(400);
      expect(endArgs).toEqual([]);
    },
  );

  test("열린 진입을 읽지 못하면 500 이고 닫지 않는다", async () => {
    kit.state.rows.premium_entry_sessions = () => {
      throw new Error("boom");
    };

    expect((await end()).status).toBe(500);
    expect(endArgs).toEqual([]);
  });

  test.each(["school_admin", "hq_proxy"])(
    "담임 컨설턴트가 아니면(%s) 403 이고 닫지 않는다",
    async (kind) => {
      kit.state.actor.kind = kind;

      expect((await end()).status).toBe(403);
      expect(endArgs).toEqual([]);
    },
  );

  test("DB 호출이 실패하면 500 이다", async () => {
    kit.state.rpc.fn_premium_entry_end = () => ({
      data: null,
      error: { code: "XX000", message: "boom" },
    });

    expect((await end()).status).toBe(500);
  });
});

const current = () => callRoute({ app, path: "/api/console/entry" });

describe("GET /api/console/entry", () => {
  let checkArgs: Record<string, unknown>[];
  /** fn_premium_entry_student 가 돌려주는 줄. 다섯 조건 가운데 하나라도 깨지면 비어 있다. */
  let live: unknown[];

  beforeEach(() => {
    checkArgs = [];
    live = [{ student_id: STUDENT, service: "심화탐구" }];
    kit.state.rpc.fn_premium_entry_student = (args) => {
      checkArgs.push(args);
      return { data: live, error: null };
    };
  });

  test("열린 진입을 시작 응답과 같은 모양으로 준다", async () => {
    const r = await current();

    expect(r.status).toBe(200);
    expect(premiumEntryCurrentResponseSchema.parse(r.body)).toEqual({
      entry: {
        sessionId: SESSION,
        studentName: "김서연",
        service: "심화탐구",
        expiresAt: "2026-12-24T17:00:00.000Z",
      },
    });
    expect(checkArgs).toEqual([
      { p_session: SESSION, p_consultant: "profile-1" },
    ]);
    expect(kit.state.nullFilters).toContainEqual({
      table: "premium_entry_sessions",
      method: "is",
      args: ["ended_at", null],
    });
  });

  test("진입 조건이 깨진 세션은 열린 것으로 답하지 않고 닫지도 않는다", async () => {
    live = [];

    const r = await current();

    expect([r.status, r.body]).toEqual([200, { entry: null }]);
    expect(kit.state.events).not.toContain("rpc:fn_premium_entry_end");
  });

  test("열린 세션이 없으면 확인 함수를 부르지 않고 null 이다", async () => {
    kit.state.rows.premium_entry_sessions = () => null;

    const r = await current();

    expect([r.status, r.body]).toEqual([200, { entry: null }]);
    expect(checkArgs).toEqual([]);
  });

  test("확인 함수가 실패하면 500 이고 학생 이름을 주지 않는다", async () => {
    kit.state.rpc.fn_premium_entry_student = () => ({
      data: null,
      error: { code: "XX000", message: "boom" },
    });

    const r = await current();

    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain("김서연");
  });

  test.each(["school_admin", "hq_proxy"])(
    "담임 컨설턴트가 아니면(%s) 403 이다",
    async (kind) => {
      kit.state.actor.kind = kind;

      expect((await current()).status).toBe(403);
    },
  );
});
