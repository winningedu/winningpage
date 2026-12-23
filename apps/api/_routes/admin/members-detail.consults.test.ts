// GET, POST /api/admin/members/:id/consults 와 GET /:id/consult-counselors 계약 검증. 관리자가 남기는 수기 상담 기록(등록과 목록).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createSectionAdmin,
  type SectionDb,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import {
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";
import {
  ADMIN_ID,
  MEMBER_ID,
  OTHER_ID,
  seedMembersDb,
} from "#api/_lib/members/membersTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  db: null as unknown as SectionDb,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createSectionAdmin(kit.state, kit.db),
}));

import { app } from "#api/_routes/app.js";

const consults = { app, path: "/api/admin/members/:id/consults" };
const counselors = { app, path: "/api/admin/members/:id/consult-counselors" };

const MENTOR = "7d3e4c5d-6f70-4182-8c9d-1e2f3a4b5c6d";
const NAMELESS = "8e4f5d6e-7081-4293-9dae-2f3a4b5c6d7e";
const STUDENT_B = "9f506e7f-8192-43a4-8ebf-3a4b5c6d7e8f";
const ANON = "0a617f80-92a3-44b5-8fc0-4b5c6d7e8f90";
const OR_ACTIVE = "is_active.is.null,is_active.eq.true";

const LOGS = [
  {
    id: "c-1",
    member_id: MEMBER_ID,
    kind: "visit",
    status: "done",
    consulted_at: "2026-11-01T01:00:00+00:00",
    content: "첫 상담",
    counselor_id: null,
    counselor_name: "운영팀",
    created_by: ADMIN_ID,
  },
  {
    id: "c-2",
    member_id: MEMBER_ID,
    kind: "callmentor",
    status: "scheduled",
    consulted_at: "2026-12-10T05:30:00+00:00",
    content: "예정 상담",
    counselor_id: MENTOR,
    counselor_name: null,
    created_by: ADMIN_ID,
  },
  {
    id: "c-3",
    member_id: MEMBER_ID,
    kind: "parent",
    status: "done",
    consulted_at: "2026-11-20T09:00:00+00:00",
    content: "탈퇴 멘토 상담",
    counselor_id: null,
    counselor_name: null,
    created_by: null,
  },
  {
    id: "c-4",
    member_id: MEMBER_ID,
    kind: "online",
    status: "done",
    consulted_at: "2026-11-21T09:00:00+00:00",
    content: "같은 멘토 두 번째",
    counselor_id: MENTOR,
    counselor_name: null,
    created_by: ADMIN_ID,
  },
  {
    id: "c-5",
    member_id: MEMBER_ID,
    kind: "online",
    status: "done",
    consulted_at: "2026-11-22T09:00:00+00:00",
    content: "이름 없는 멘토",
    counselor_id: NAMELESS,
    counselor_name: null,
    created_by: ADMIN_ID,
  },
  {
    id: "c-9",
    member_id: OTHER_ID,
    kind: "visit",
    status: "done",
    consulted_at: "2026-12-01T00:00:00+00:00",
    content: "다른 회원",
    counselor_id: null,
    counselor_name: "운영팀",
    created_by: ADMIN_ID,
  },
];

const tables = () => ({
  profiles: [
    { id: MEMBER_ID, member_type: "student", name: "학생", is_active: true },
    { id: MENTOR, member_type: "mentor", name: "정하윤", is_active: null },
    { id: NAMELESS, member_type: "mentor", name: "  ", is_active: true },
    { id: STUDENT_B, member_type: "student", name: "다른 학생" },
    { id: ANON, member_type: "student", name: null, is_active: false },
  ],
  member_consult_logs: LOGS.map((row) => ({ ...row })),
});

const valid = {
  kind: "visit",
  counselorId: null,
  status: "done",
  consultedAt: "2026-12-04T03:05:00.000Z",
  content: " 진로 상담 ",
};

const list = (id = MEMBER_ID) => callRoute(consults, { query: { id } });
const post = (body: unknown, id = MEMBER_ID) =>
  callRoute(consults, { method: "POST", query: { id }, body });
const inserts = () =>
  kit.db.calls.filter(
    (c) => c.table === "member_consult_logs" && c.op === "insert",
  );

beforeEach(() => {
  kit.state = createKitState();
  kit.db = seedMembersDb(kit.state, "edit", tables());
});

describe("GET /api/admin/members/:id/consults", () => {
  test("회원의 기록을 상담 일시 최신순으로 돌려주고 상담자 표시 문자열을 완성한다", async () => {
    kit.db = seedMembersDb(kit.state, "view", tables());

    const r = await list();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          id: "c-2",
          kind: "callmentor",
          status: "scheduled",
          consultedAt: "2026-12-10T05:30:00.000Z",
          content: "예정 상담",
          counselorName: "정하윤 멘토",
        },
        {
          id: "c-5",
          kind: "online",
          status: "done",
          consultedAt: "2026-11-22T09:00:00.000Z",
          content: "이름 없는 멘토",
          counselorName: "탈퇴한 상담자",
        },
        {
          id: "c-4",
          kind: "online",
          status: "done",
          consultedAt: "2026-11-21T09:00:00.000Z",
          content: "같은 멘토 두 번째",
          counselorName: "정하윤 멘토",
        },
        {
          id: "c-3",
          kind: "parent",
          status: "done",
          consultedAt: "2026-11-20T09:00:00.000Z",
          content: "탈퇴 멘토 상담",
          counselorName: "탈퇴한 상담자",
        },
        {
          id: "c-1",
          kind: "visit",
          status: "done",
          consultedAt: "2026-11-01T01:00:00.000Z",
          content: "첫 상담",
          counselorName: "운영팀",
        },
      ],
    });
    const read = kit.db.calls.find((c) => c.table === "member_consult_logs");
    expect(read?.filters).toEqual([["member_id", "eq", MEMBER_ID]]);
    expect(read?.orders).toEqual([
      ["consulted_at", false],
      ["id", false],
    ]);
    expect(read?.limit).toBeUndefined();
  });

  test("상담자 이름은 profiles 를 한 번만 읽고 id 를 한 번씩만 묻는다", async () => {
    await list();

    const nameReads = kit.db.calls.filter(
      (c) =>
        c.table === "profiles" && c.filters.some(([, kind]) => kind === "in"),
    );
    expect(nameReads).toHaveLength(1);
    expect(nameReads[0]?.filters).toEqual([["id", "in", [MENTOR, NAMELESS]]]);
  });

  test("기록이 없으면 빈 목록이고 상담자 이름을 읽지 않는다", async () => {
    kit.db.tables.member_consult_logs = [];

    const r = await list();

    expect(r.body).toEqual({ items: [] });
    expect(
      kit.db.calls.some(
        (c) =>
          c.table === "profiles" && c.filters.some(([, kind]) => kind === "in"),
      ),
    ).toBe(false);
  });

  test("없는 회원은 404 NOT_FOUND", async () => {
    const r = await list(STUDENT_B.replace("9f", "aa"));

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
  });

  test("members 권한이 없으면 403 이고 읽지 않는다", async () => {
    kit.db = seedMembersDb(kit.state, "none", tables());

    expect((await list()).status).toBe(403);
    expect(kit.db.calls.some((c) => c.table === "member_consult_logs")).toBe(
      false,
    );
  });

  test("uuid 가 아닌 id 는 400 이다", async () => {
    const r = await list("x");

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("읽기 오류는 500 INTERNAL_ERROR", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.db.errors.push({
      table: "member_consult_logs",
      op: "select",
      error: { code: "42501" },
    });

    const r = await list();

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "INTERNAL_ERROR" });
  });
});

describe("POST /api/admin/members/:id/consults", () => {
  test("운영팀 상담은 counselor_name 을 운영팀으로 저장하고 201 로 만든 행을 돌려준다", async () => {
    const r = await post(valid);

    expect(r.status).toBe(201);
    expect(r.body).toEqual({
      id: expect.any(String),
      kind: "visit",
      status: "done",
      consultedAt: "2026-12-04T03:05:00.000Z",
      content: "진로 상담",
      counselorName: "운영팀",
    });
    expect(inserts()[0]?.values).toEqual({
      member_id: MEMBER_ID,
      kind: "visit",
      counselor_id: null,
      counselor_name: "운영팀",
      status: "done",
      consulted_at: "2026-12-04T03:05:00.000Z",
      content: "진로 상담",
      created_by: ADMIN_ID,
    });
  });

  test("멘토 상담은 counselor_id 만 저장하고 이름은 저장하지 않는다", async () => {
    const r = await post({
      ...valid,
      kind: "callmentor",
      status: "scheduled",
      counselorId: MENTOR,
    });

    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      kind: "callmentor",
      status: "scheduled",
      counselorName: "정하윤 멘토",
    });
    expect(inserts()[0]?.values).toMatchObject({
      counselor_id: MENTOR,
      counselor_name: null,
    });
    const check = kit.db.calls.find(
      (c) =>
        c.table === "profiles" &&
        c.filters.some(([col, , v]) => col === "id" && v === MENTOR),
    );
    expect(check?.filters).toEqual([
      ["id", "eq", MENTOR],
      ["member_type", "eq", "mentor"],
    ]);
    expect(check?.or).toBe(OR_ACTIVE);
  });

  test.each([
    ["멘토가 아닌 회원", STUDENT_B],
    ["이름 없는 멘토", NAMELESS],
    ["없는 회원", "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b"],
  ])(
    "상담자가 %s 이면 400 COUNSELOR_INVALID 이고 쓰지 않는다",
    async (_label, counselorId) => {
      const r = await post({ ...valid, counselorId });

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "COUNSELOR_INVALID" });
      expect(inserts()).toHaveLength(0);
    },
  );

  test("없는 회원은 404 NOT_FOUND 이고 쓰지 않는다", async () => {
    const r = await post(valid, "1b2c3d4e-5f60-4718-8a9b-0c1d2e3f4a5b");

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "NOT_FOUND" });
    expect(inserts()).toHaveLength(0);
  });

  test("익명화된 회원은 409 MEMBER_INACTIVE 이고 쓰지 않는다", async () => {
    const r = await post(valid, ANON);

    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: "MEMBER_INACTIVE" });
    expect(inserts()).toHaveLength(0);
  });

  test.each([
    ["빈 내용", { ...valid, content: "  " }],
    ["모르는 유형", { ...valid, kind: "phone" }],
    ["시간대 없는 일시", { ...valid, consultedAt: "2026-12-04T12:05" }],
    ["다른 키", { ...valid, createdBy: MENTOR }],
    [
      "상담자 누락",
      {
        kind: "visit",
        status: "done",
        consultedAt: valid.consultedAt,
        content: "x",
      },
    ],
  ])("%s 은 400 VALIDATION_FAILED 이고 쓰지 않는다", async (_label, body) => {
    const r = await post(body);

    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(inserts()).toHaveLength(0);
  });

  test("view 권한이면 403 이고 쓰지 않는다", async () => {
    kit.db = seedMembersDb(kit.state, "view", tables());

    const r = await post(valid);

    expect(r.status).toBe(403);
    expect(inserts()).toHaveLength(0);
  });

  test.each([
    ["member_consult_logs_member_id_fkey", 404, "NOT_FOUND"],
    ["member_consult_logs_counselor_id_fkey", 400, "COUNSELOR_INVALID"],
    ["member_consult_logs_created_by_fkey", 500, "INTERNAL_ERROR"],
  ])("쓰기 중 FK 위반(%s)은 %i %s", async (constraint, status, code) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.db.errors.push({
      table: "member_consult_logs",
      op: "insert",
      error: {
        code: "23503",
        message: `insert or update on table "member_consult_logs" violates foreign key constraint "${constraint}"`,
      },
    });

    const r = await post(valid);

    expect(r.status).toBe(status);
    expect(r.body).toMatchObject({ code });
  });
});

describe("GET /api/admin/members/:id/consult-counselors", () => {
  test("이름 있는 활성 멘토만 이름순으로 돌려준다", async () => {
    kit.db = seedMembersDb(kit.state, "view", tables());

    const r = await callRoute(counselors, { query: { id: MEMBER_ID } });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [{ id: MENTOR, name: "정하윤" }] });
    const read = kit.db.calls.find(
      (c) =>
        c.table === "profiles" &&
        c.filters.some(([col]) => col === "member_type"),
    );
    expect(read?.filters).toEqual([["member_type", "eq", "mentor"]]);
    expect(read?.or).toBe(OR_ACTIVE);
    expect(read?.orders).toEqual([["name", true]]);
  });

  test("읽기 오류는 500 INTERNAL_ERROR", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.db.errors.push({
      table: "profiles",
      op: "select",
      error: { code: "x" },
    });

    const r = await callRoute(counselors, { query: { id: MEMBER_ID } });

    expect(r.status).toBe(500);
  });
});
