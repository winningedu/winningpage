// GET /api/admin/mentor-applications 계약 검증.

import { mentorApplicationListSchema } from "@winning/shared/mentor-application/contract.js";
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
  problemCode,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";
import { createKitState } from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/mentor-applications" };

let rows: Respond = () => ({ data: [{ id: "m1" }], count: 1, error: null });

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "mentorApplications", level }] : [],
    tables: { mentor_applications: (query) => rows(query) },
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

beforeEach(() => {
  rows = () => ({ data: [{ id: "m1" }], count: 1, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function useRows(table: Record<string, unknown>[], level: "view" | "download") {
  const state = createKitState();
  seedAdmin(state, level, "mentorApplications");
  const db = createSectionDb({
    mentor_applications: table,
    admin_access_logs: [],
  });
  kit.admin = createSectionAdmin(state, db);
  return db;
}

const applicant = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: "이서준",
  university: "한국대학교",
  major: "수학과",
  phone: "010-1111-2222",
  email: "mentor@example.com",
  created_at: "2026-02-01T00:00:00Z",
  ...over,
});

const ids = (body: unknown) =>
  (body as { items: { id: string }[] }).items.map((row) => row.id);

const SEARCHED = [
  applicant("name", { name: "김태운" }),
  applicant("univ", { university: "바다대학교" }),
  applicant("major", { major: "천문학과" }),
  applicant("tail", { phone: "010 9876 5432" }),
  applicant("short", { phone: "123456" }),
];

describe("GET /api/admin/mentor-applications 검색", () => {
  test.each([
    ["이름 초성", "ㄱㅌㅇ", ["name"]],
    ["대학교", "바다대", ["univ"]],
    ["학과", "천문", ["major"]],
    ["구분 기호가 든 번호의 뒤 4자리", "5432", ["tail"]],
    ["전화 가운데 4자리", "9876", []],
    ["전화 전체", "010 9876 5432", []],
    ["7자리 미만 번호의 뒤 4자리", "3456", []],
    ["이메일", "mentor@example.com", []],
  ])("%s", async (_, q, expected) => {
    useRows(SEARCHED, "view");
    const r = await callRoute(route, { query: { q } });
    expect(ids(r.body)).toEqual(expected);
  });
});

describe("GET /api/admin/mentor-applications", () => {
  test("view 권한이면 최신순 { items, total } 을 돌려준다", async () => {
    const admin = setup();
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [{ id: "m1" }], total: 1 });
    expect(mentorApplicationListSchema.safeParse(r.body).success).toBe(true);
    const query = firstQuery(admin, "mentor_applications");
    // 화면이 쓰는 열만 읽는다(motivation, memo 같은 긴 글은 싣지 않는다).
    expect(String(argsOf(query, "select")?.[0]).split(", ")).toEqual([
      "id",
      "name",
      "university",
      "major",
      "phone",
      "status",
      "created_at",
    ]);
    expect(argsOf(query, "order")).toEqual([
      "created_at",
      { ascending: false },
    ]);
  });

  test("권한 행이 없으면 403 FORBIDDEN 이다", async () => {
    setup(null);
    const r = await callRoute(route);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
  });

  test("쓰기 메서드는 405 이고 쓰지 않는다", async () => {
    const admin = setup("edit");
    const r = await callRoute(route, { method: "POST", body: {} });
    expect(r.status).toBe(405);
    expect(problemCode(r.body)).toBe("METHOD_NOT_ALLOWED");
    expect(r.headers.allow).toBe("GET, HEAD");
    expect(admin.queries.map((q) => q.table)).not.toContain(
      "mentor_applications",
    );
  });

  // PostgREST 는 한 번에 1000행까지만 주므로 뒤쪽은 그 범위를 직접 읽는다.
  test("1000건이 넘어도 최신순, 같은 시각은 id 순으로 뒤쪽까지 읽는다", async () => {
    const many = Array.from({ length: 1005 }, (_, i) => ({
      id: `m-${String(1004 - i).padStart(4, "0")}`,
      created_at: `2026-02-0${1 + (i % 5)}T00:00:00Z`,
    }));
    useRows(many, "view");
    const expected = [...many]
      .sort(
        (a, b) =>
          b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
      )
      .map((row) => row.id);

    const r = await callRoute(route, { query: { page: "51" } });

    expect(ids(r.body)).toEqual(expected.slice(1000));
    expect(r.body).toMatchObject({ total: 1005 });
  });

  test("같은 시각 45건을 20건씩 읽으면 한 번씩 나오고 total, 내보내기 건수와 같다", async () => {
    const same = Array.from({ length: 45 }, (_, i) => applicant(`m-${i}`));
    useRows([...same, applicant("x", { name: "박서준" })], "download");
    const q = "이서준";

    const pages = await Promise.all(
      ["1", "2", "3"].map((page) => callRoute(route, { query: { q, page } })),
    );
    const exported = await callRoute(
      { app, path: `${route.path}/export` },
      { query: { q } },
    );

    const seen = pages.flatMap((r) => ids(r.body));
    expect(pages.map((r) => ids(r.body).length)).toEqual([20, 20, 5]);
    expect(new Set(seen).size).toBe(45);
    for (const r of pages) expect(r.body).toMatchObject({ total: 45 });
    expect(ids(exported.body)).toHaveLength(45);
  });

  test("끝을 넘은 쪽은 200, 빈 items, 실제 total 이다", async () => {
    useRows([applicant("a")], "view");
    const r = await callRoute(route, { query: { page: "9" } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [], total: 1 });
  });

  test.each(["0", "1.5", "3abc"])("page=%s 는 400 이다", async (page) => {
    setup();
    expect((await callRoute(route, { query: { page } })).status).toBe(400);
  });

  // 덩어리를 읽는 사이 새 신청이 들어오면 앞 덩어리의 끝 행이 다시 온다.
  test("내보내기는 덩어리 사이에 겹친 행을 한 번만 담는다", async () => {
    const chunk = Array.from({ length: 1000 }, (_, i) => ({ id: `m-${i}` }));
    rows = (query) => ({
      data: argsOf(query, "range")?.[0] ? [{ id: "m-999" }] : chunk,
      error: null,
    });
    setup("download");

    const r = await callRoute({ app, path: `${route.path}/export` });

    expect(ids(r.body)).toHaveLength(1000);
  });

  test("조회 오류는 500 이다", async () => {
    rows = () => ({ data: null, error: { message: "boom" } });
    setup();
    expect((await callRoute(route)).status).toBe(500);
  });
});
