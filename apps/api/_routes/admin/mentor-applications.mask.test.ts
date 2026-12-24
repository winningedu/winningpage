// 멘토 신청의 연락처는 서버가 가리고, 원본은 contact(조회 권한)와 export(다운로드 권한)만 준다(A3, A4, A5, REV-01#16.3).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createSectionAdmin,
  createSectionDb,
  seedAdmin,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import {
  argsOf,
  callRoute,
  createAdminFake,
  firstQuery,
} from "#api/_lib/adminRoute.testkit.js";
import { createKitState } from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

// 감사 행 적재까지 본다(전역 목을 푼다).
vi.unmock("#api/_lib/accessLog/adminWrite.js");

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const ID = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const BASE = "/api/admin/mentor-applications";
const ROW = {
  id: ID,
  name: "김지원",
  phone: "010-1111-2222",
  email: "mentor@example.com",
  status: "submitted",
};
const MASKED = { phone: "010-****-2222", email: "me****@example.com" };

function setup(level: string) {
  kit.admin = createAdminFake({
    permissions: [{ resource_key: "mentorApplications", level }],
    tables: {
      mentor_applications: (query) => ({
        data: query.calls.some((c) => c.method === "maybeSingle") ? ROW : [ROW],
        error: null,
        count: 1,
      }),
    },
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const logged = (admin: ReturnType<typeof createAdminFake>) =>
  admin.queries.filter((q) => q.table === "admin_access_logs");

const call = (path: string, request: Parameters<typeof callRoute>[1] = {}) =>
  callRoute({ app, path }, request);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("목록과 상세 (A3)", () => {
  test("목록에 원본 번호와 이메일이 없다", async () => {
    setup("view");
    const r = await call(BASE);
    expect(r.status).toBe(200);
    expect((r.body as { items: unknown[] }).items).toEqual([
      { ...ROW, ...MASKED },
    ]);
  });

  test("상세에 원본 번호와 이메일이 없다", async () => {
    setup("view");
    const r = await call(`${BASE}/:id`, { query: { id: ID } });
    expect(r.body).toEqual({ ...ROW, ...MASKED });
  });

  test("상태를 바꾼 응답에도 원본이 없다", async () => {
    setup("edit");
    const r = await call(`${BASE}/:id`, {
      method: "PATCH",
      query: { id: ID },
      body: { status: "screening" },
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ...ROW, ...MASKED });
  });
});

describe("GET /:id/contact (A4)", () => {
  test("view 권한이면 원본을 주고 unmask 기록이 1행 남는다", async () => {
    const admin = setup("view");
    const r = await call(`${BASE}/:id/contact`, { query: { id: ID } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ phone: ROW.phone, email: ROW.email });
    await vi.waitFor(() => expect(logged(admin)).toHaveLength(1));
    expect(
      argsOf(firstQuery(admin, "admin_access_logs"), "insert")?.[0],
    ).toMatchObject({
      action: "unmask",
      resource_key: "mentorApplications",
      target_id: ID,
    });
  });
});

describe("GET /export (A5)", () => {
  test("view 권한은 403 이다", async () => {
    setup("view");
    expect((await call(`${BASE}/export`)).status).toBe(403);
  });

  test("download 권한이면 원본과 download 기록", async () => {
    const admin = setup("download");
    const r = await call(`${BASE}/export`);
    expect(r.status).toBe(200);
    expect((r.body as { items: unknown[] }).items).toEqual([ROW]);
    await vi.waitFor(() => expect(logged(admin)).toHaveLength(1));
    expect(
      argsOf(firstQuery(admin, "admin_access_logs"), "insert")?.[0],
    ).toMatchObject({ action: "download", row_count: 1 });
  });

  test("검색어를 주면 그 조건의 행만 내려받고 기록의 행 수도 같다", async () => {
    const state = createKitState();
    seedAdmin(state, "download", "mentorApplications");
    const db = createSectionDb({
      mentor_applications: [ROW, { ...ROW, id: "other", name: "박서준" }],
      admin_access_logs: [],
    });
    kit.admin = createSectionAdmin(state, db);

    const r = await call(`${BASE}/export`, { query: { q: "김지원" } });

    expect((r.body as { items: unknown[] }).items).toEqual([ROW]);
    await vi.waitFor(() => expect(db.tables.admin_access_logs).toHaveLength(1));
    expect(db.tables.admin_access_logs?.[0]).toMatchObject({ row_count: 1 });
  });

  test("1000건이 넘어도 전부 내려받고 기록의 행 수도 전부다", async () => {
    const state = createKitState();
    seedAdmin(state, "download", "mentorApplications");
    const db = createSectionDb({
      mentor_applications: Array.from({ length: 1001 }, (_, i) => ({
        ...ROW,
        id: `m-${i}`,
      })),
      admin_access_logs: [],
    });
    kit.admin = createSectionAdmin(state, db);

    const r = await call(`${BASE}/export`);

    expect((r.body as { items: unknown[] }).items).toHaveLength(1001);
    await vi.waitFor(() => expect(db.tables.admin_access_logs).toHaveLength(1));
    expect(db.tables.admin_access_logs?.[0]).toMatchObject({ row_count: 1001 });
  });
});
