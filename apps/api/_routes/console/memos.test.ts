// /api/console/memos 계약 검증(W9 교사 메모). 열람 범위, 저장의 멱등, 범위 밖, 감사 로그.

import {
  memoSaveResponseSchema,
  memosResponseSchema,
} from "@winning/shared/console/memos.js";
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

const REQUEST_ID = "0b4c2a54-6d1e-4a8c-9a3a-1f2e3d4c5b6a";

const route = { app, path: "/api/console/memos" };
const get = (query: Record<string, string> = { studentId: "s1" }) =>
  callRoute(route, { method: "GET", query });
const post = (body: unknown) => callRoute(route, { method: "POST", body });
const memosOf = async (query?: Record<string, string>) => {
  const r = await get(query);
  expect(r.status).toBe(200);
  return memosResponseSchema.parse(r.body).memos;
};
const savedOf = (r: { body: unknown }) =>
  memoSaveResponseSchema.parse(r.body).memo;

const memo = (over: Record<string, unknown>) => ({
  id: "m1",
  tenant_id: "tenant-1",
  student_id: "s1",
  author_teacher_id: "t-home",
  proxy_session_id: null,
  body: "진로 상담 필요",
  request_id: REQUEST_ID,
  school_year: 2026,
  created_at: "2026-10-28T01:00:00Z",
  hidden_at: null,
  ...over,
});

const MEMOS = [
  memo({ id: "m1" }),
  memo({
    id: "m2",
    author_teacher_id: "t-admin",
    body: "목표시간 점검",
    created_at: "2026-10-14T01:00:00Z",
  }),
  memo({ id: "m3", body: "지운 메모", hidden_at: "2026-10-30T00:00:00Z" }),
  memo({ id: "m4", student_id: "s2", body: "다른 학생" }),
  memo({
    id: "m5",
    author_teacher_id: null,
    proxy_session_id: "ps1",
    body: "본사 대행 입력",
    created_at: "2026-10-20T01:00:00Z",
  }),
  memo({
    id: "m6",
    author_teacher_id: null,
    proxy_session_id: "ps2",
    body: "다른 대행 세션 입력",
    created_at: "2026-10-21T01:00:00Z",
  }),
  memo({
    id: "m7",
    school_year: 2025,
    body: "지난 학년도 담임 메모",
    created_at: "2025-10-01T01:00:00Z",
  }),
  memo({
    id: "m8",
    school_year: 2025,
    author_teacher_id: "t-admin",
    body: "지난 학년도 관리자 메모",
    created_at: "2025-10-02T01:00:00Z",
  }),
];

const homeroom = () =>
  schoolAdminActor({
    kind: "homeroom",
    class_ids: ["c-A"],
    teacher_id: "t-home",
  });

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = homeroom();
  kit.state.rows.tenants = () => ({ school_year: 2026, org_type: "학교" });
  kit.state.rows.student_enrollments = (f) =>
    matchRows(
      [
        {
          tenant_id: "tenant-1",
          school_year: 2026,
          status: "active",
          student_id: "s1",
          grade: "고2",
          class_id: "c-A",
          number: 1,
        },
        {
          tenant_id: "tenant-1",
          school_year: 2026,
          status: "active",
          student_id: "s2",
          grade: "고2",
          class_id: "c-B",
          number: 2,
        },
      ],
      f,
    );
  kit.state.rows.teachers = (f) =>
    matchRows(
      [
        { id: "t-home", name: "박지훈", tenant_id: "tenant-1" },
        { id: "t-admin", name: "최민정", tenant_id: "tenant-1" },
      ],
      f,
    );
  kit.state.rows.teacher_memos = (f) => matchRows(MEMOS, f);
  kit.state.rows.student_extra_classes = () => [];
});

describe("GET /api/console/memos", () => {
  test("a homeroom sees every visible memo of the student, newest first, and can delete only its own", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(memosResponseSchema.parse(r.body).memos).toEqual([
      expect.objectContaining({
        id: "m1",
        authorName: "박지훈",
        canDelete: true,
      }),
      expect.objectContaining({
        id: "m6",
        canDelete: false,
      }),
      expect.objectContaining({
        id: "m5",
        canDelete: false,
      }),
      expect.objectContaining({
        id: "m2",
        authorName: "최민정",
        canDelete: false,
      }),
    ]);
  });

  test("a homeroom of an extra class of the student reads only the current school year memos like a primary homeroom, a teacher with neither class is 404", async () => {
    kit.state.rows.student_extra_classes = (f) =>
      matchRows(
        [
          {
            tenant_id: "tenant-1",
            student_id: "s2",
            school_year: 2026,
            class_id: "c-A",
          },
        ],
        f,
      );
    kit.state.rows.teacher_memos = (f) =>
      matchRows(
        [...MEMOS, memo({ id: "m9", student_id: "s2", school_year: 2025 })],
        f,
      );

    expect((await memosOf({ studentId: "s2" })).map((m) => m.id)).toEqual([
      "m4",
    ]);

    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-Z"],
      teacher_id: "t-home",
    });
    expect((await get({ studentId: "s2" })).status).toBe(404);
  });

  test("a homeroom does not see memos of a past school year", async () => {
    const ids = (await memosOf()).map((m) => m.id);
    expect(ids).not.toContain("m7");
    expect(ids).not.toContain("m8");
  });

  test("opening the list leaves a view audit record and a failing audit write fails the request", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(kit.state.inserts).toHaveLength(1);
    expect(kit.state.inserts[0]).toMatchObject({
      table: "admin_access_logs",
      row: {
        action: "view",
        resource_key: "teacherMemoList",
        target_id: "s1",
      },
    });

    kit.state.insertErrors.admin_access_logs = { message: "down" };
    expect((await get()).status).toBe(500);
  });

  test("a rejected list request leaves no view audit record", async () => {
    await get({ studentId: "s2" });
    expect(kit.state.inserts).toEqual([]);
  });

  test("a proxy session sees memos like a school admin, the same proxy session's current-year memos and every past-year memo, and may delete only its own", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "hq_proxy",
      teacher_id: null,
      proxy_session_id: "ps1",
    });
    const memos = await memosOf();
    expect(memos.map((m) => [m.id, m.canDelete])).toEqual([
      ["m5", true],
      ["m8", false],
      ["m7", false],
    ]);
    expect(memos[0]?.authorName).toBe("본사 대행");
  });

  test("a school admin sees the own current-year memos and every past-year memo, never others' current-year memos", async () => {
    kit.state.actor = schoolAdminActor({ teacher_id: "t-admin" });
    const memos = await memosOf();
    expect(memos.map((m) => [m.id, m.canDelete])).toEqual([
      ["m2", true],
      ["m8", true],
      ["m7", false],
    ]);
  });

  test("a missing studentId is 400 and a student out of scope is 404", async () => {
    const missing = await get({});
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ code: "VALIDATION_FAILED" });
    const outside = await get({ studentId: "s2" });
    expect(outside.status).toBe(404);
    expect(outside.body).toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("POST /api/console/memos", () => {
  const body = (over: Record<string, unknown> = {}) => ({
    studentId: "s1",
    body: "  오늘 상담 내용  ",
    requestId: REQUEST_ID,
    ...over,
  });

  test("saves the trimmed body for the author, writes one audit record and returns the memo", async () => {
    kit.state.rows.teacher_memos = (f) =>
      matchRows(
        [memo({ id: "new", body: "오늘 상담 내용", request_id: REQUEST_ID })],
        f,
      );
    const r = await post(body());

    expect(r.status).toBe(200);
    expect(
      kit.state.inserts.find((i) => i.table === "teacher_memos")?.row,
    ).toEqual({
      tenant_id: "tenant-1",
      student_id: "s1",
      author_teacher_id: "t-home",
      body: "오늘 상담 내용",
      request_id: REQUEST_ID,
      school_year: 2026,
    });
    expect(savedOf(r)).toMatchObject({
      id: "new",
      authorName: "박지훈",
      canDelete: true,
    });
    const audit = kit.state.inserts.filter(
      (i) => i.table === "admin_access_logs",
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.row).toMatchObject({
      action: "update",
      resource_key: "teacherMemo",
      target_id: "new",
    });
  });

  test("a blank body, a body over 2000 characters and a bad request id are 400 and write nothing", async () => {
    for (const bad of [
      body({ body: "   " }),
      body({ body: "가".repeat(2001) }),
      body({ requestId: "not-a-uuid" }),
      body({ studentId: "" }),
    ]) {
      const r = await post(bad);
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    }
    expect(kit.state.inserts).toEqual([]);
  });

  test("a student out of scope is 404 and writes nothing", async () => {
    const r = await post(body({ studentId: "s2" }));
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(kit.state.inserts).toEqual([]);
  });

  test("a homeroom of an extra class of the student writes a memo for the current school year, a teacher with neither class is 404 and writes nothing", async () => {
    kit.state.rows.student_extra_classes = (f) =>
      matchRows(
        [
          {
            tenant_id: "tenant-1",
            student_id: "s2",
            school_year: 2026,
            class_id: "c-A",
          },
        ],
        f,
      );
    kit.state.rows.teacher_memos = (f) =>
      matchRows(
        [memo({ id: "new", student_id: "s2", body: "오늘 상담 내용" })],
        f,
      );

    const r = await post(body({ studentId: "s2" }));
    expect(r.status).toBe(200);
    expect(
      kit.state.inserts.find((i) => i.table === "teacher_memos")?.row,
    ).toMatchObject({
      student_id: "s2",
      author_teacher_id: "t-home",
      school_year: 2026,
    });

    kit.state.inserts.length = 0;
    kit.state.actor = schoolAdminActor({
      kind: "homeroom",
      class_ids: ["c-Z"],
      teacher_id: "t-home",
    });
    expect((await post(body({ studentId: "s2" }))).status).toBe(404);
    expect(kit.state.inserts).toEqual([]);
  });

  test("a proxy session writes the memo with the proxy session as author and no teacher", async () => {
    kit.state.actor = schoolAdminActor({
      kind: "hq_proxy",
      teacher_id: null,
      proxy_session_id: "ps1",
    });
    kit.state.rows.teacher_memos = (f) =>
      matchRows(
        [
          memo({
            id: "new",
            author_teacher_id: null,
            proxy_session_id: "ps1",
            body: "오늘 상담 내용",
          }),
        ],
        f,
      );

    const r = await post(body());

    expect(r.status).toBe(200);
    expect(
      kit.state.inserts.find((i) => i.table === "teacher_memos")?.row,
    ).toEqual({
      tenant_id: "tenant-1",
      student_id: "s1",
      proxy_session_id: "ps1",
      body: "오늘 상담 내용",
      request_id: REQUEST_ID,
      school_year: 2026,
    });
    expect(savedOf(r)).toMatchObject({
      id: "new",
      authorName: "본사 대행",
      canDelete: true,
    });
    expect(
      kit.state.inserts.filter((i) => i.table === "admin_access_logs"),
    ).toHaveLength(1);
  });

  test("an actor with neither a teacher nor a proxy session cannot write", async () => {
    kit.state.actor = schoolAdminActor({ teacher_id: null });
    const r = await post(body());
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "FORBIDDEN",
      detail: "메모를 쓸 수 없습니다.",
    });
    expect(kit.state.inserts).toEqual([]);
  });

  test("the same request id with the same content replays the stored memo without a second audit record", async () => {
    kit.state.insertErrors.teacher_memos = { code: "23505" };
    kit.state.rows.teacher_memos = (f) =>
      matchRows(
        [memo({ id: "m1", body: "오늘 상담 내용", request_id: REQUEST_ID })],
        f,
      );
    const r = await post(body());
    expect(r.status).toBe(200);
    expect(savedOf(r).id).toBe("m1");
    expect(
      kit.state.inserts.filter((i) => i.table === "admin_access_logs"),
    ).toEqual([]);
  });

  test("the same request id with different content is 422 IDEMPOTENCY_KEY_MISMATCH", async () => {
    kit.state.insertErrors.teacher_memos = { code: "23505" };
    kit.state.rows.teacher_memos = (f) =>
      matchRows([memo({ id: "m1", body: "다른 내용" })], f);
    const r = await post(body());
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({
      code: "IDEMPOTENCY_KEY_MISMATCH",
      detail: "같은 요청 번호로 다른 내용을 보냈어요.",
    });
  });
});

describe("/api/console/memos methods", () => {
  test("PUT is 405 with Allow GET, HEAD, POST", async () => {
    const r = await callRoute(route, { method: "PUT", body: {} });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("GET, HEAD, POST");
  });
});
