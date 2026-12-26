// GET /api/console/proxy/tenants 계약 검증(W5a 학교 목록). 본사 대행 권한이 있는 관리자만 읽는다.

import { beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({
  permissions: [] as { resource_key: string; level: string }[],
  tenants: [] as Record<string, unknown>[],
  filters: {} as Record<string, unknown>,
  db: null as unknown as
    | import("#api/_lib/admin-sections/sectionTestKit.js").SectionDb
    | null,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "admin-1", email: "hq@example.com" } },
        error: null,
      }),
    },
    rpc: (name: string) =>
      Promise.resolve(
        name === "fn_admin_effective_permissions"
          ? { data: state.permissions, error: null }
          : { data: null, error: null },
      ),
    from: (table: string) => {
      // 검색 시험만 실제 행을 거르고 나누는 메모리 DB 를 쓴다.
      if (state.db) {
        return createSectionAdmin(createKitState(), state.db).from(table);
      }
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = (col: string, value: unknown) => {
        state.filters[col] = value;
        return chain;
      };
      chain.order = () => chain;
      chain.range = () => chain;
      // biome-ignore lint/suspicious/noThenProperty: Supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
      chain.then = (resolve: (r: unknown) => unknown) =>
        resolve({ data: state.tenants, error: null });
      return chain;
    },
  }),
}));

import { proxyTenantsResponseSchema } from "@winning/shared/console/proxy/tenants.js";
import {
  createSectionAdmin,
  createSectionDb,
} from "#api/_lib/admin-sections/sectionTestKit.js";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import { createKitState } from "#api/_lib/console/consoleTestKit.js";
import { app } from "#api/_routes/app.js";

const get = () =>
  callRoute({ app, path: "/api/console/proxy/tenants" }, { method: "GET" });

beforeEach(() => {
  state.permissions = [{ resource_key: "teacherConsoleProxy", level: "edit" }];
  state.filters = {};
  state.db = null;
  state.tenants = [
    { id: "t1", code: "SM26HB83", name: "한빛고등학교", org_type: "학교" },
    { id: "t2", code: "SM26HM41", name: "한빛수학학원", org_type: "학원" },
  ];
});

describe("GET /api/console/proxy/tenants", () => {
  test("a proxy-capable admin gets the school list without the catch-all tenant", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      tenants: [
        { id: "t1", code: "SM26HB83", name: "한빛고등학교" },
        { id: "t2", code: "SM26HM41", name: "한빛수학학원" },
      ],
    });
    expect(proxyTenantsResponseSchema.safeParse(r.body).success).toBe(true);
    expect(state.filters).toEqual({ is_catch_all: false });
  });

  test("a view-only admin gets the list too (read-only proxy, Q10)", async () => {
    state.permissions = [
      { resource_key: "teacherConsoleProxy", level: "view" },
    ];

    const r = await get();

    expect(r.status).toBe(200);
  });

  // REV-01#18: 다운로드 권한은 조회를 포함한다.
  test("a download-level admin gets the list too", async () => {
    state.permissions = [
      { resource_key: "teacherConsoleProxy", level: "download" },
    ];

    const r = await get();

    expect(r.status).toBe(200);
  });

  test("an admin without teacherConsoleProxy view gets 403 and no list", async () => {
    state.permissions = [
      { resource_key: "teacherConsoleProxy", level: "none" },
    ];

    const r = await get();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("GET /api/console/proxy/tenants, 1000곳 넘음", () => {
  test("1001곳을 이름, id 순으로 모두 준다", async () => {
    const row = (id: string, name: string) => ({
      id,
      code: id,
      name,
      is_catch_all: false,
    });
    const many = Array.from({ length: 999 }, (_, i) =>
      row(
        `t${String(i).padStart(4, "0")}`,
        `학교${String(i).padStart(4, "0")}`,
      ),
    );
    state.db = createSectionDb({
      tenants: [...many, row("z2", "힣학원"), row("z1", "힣학원")],
    });

    const r = await get();

    const ids = (r.body as { tenants: { id: string }[] }).tenants.map(
      (t) => t.id,
    );
    expect(ids).toEqual([...many.map((t) => t.id), "z1", "z2"]);
  });
});

describe("GET /api/console/proxy/tenants/search", () => {
  // 1051곳이라 첫 쪽과 PostgREST 한 응답(1000행) 밖의 기관도 있다.
  const many = Array.from({ length: 1051 }, (_, i) => ({
    id: `t${i}`,
    code: `SM${String(i).padStart(4, "0")}`,
    name: `학교${String(i).padStart(4, "0")}`,
    is_catch_all: false,
  }));
  const search = async (query: Record<string, string>) => {
    const r = await callRoute(
      { app, path: "/api/console/proxy/tenants/search" },
      { query },
    );
    const body = r.body as { items?: { id: string }[]; total?: number };
    return {
      status: r.status,
      ids: body.items?.map((x) => x.id),
      total: body.total,
    };
  };
  beforeEach(() => {
    state.db = createSectionDb({
      tenants: [
        ...many,
        { id: "etc", code: "SM9999", name: "학교 미지정", is_catch_all: true },
      ],
    });
  });

  test("한 쪽은 50곳이고 이름순이며, 소속 미지정 기관을 뺀 전체 건수를 준다", async () => {
    const first = await search({});

    expect(first.total).toBe(1051);
    expect(first.ids).toEqual(many.slice(0, 50).map((x) => x.id));
    expect((await search({ page: "22" })).ids).toEqual(["t1050"]);
    expect(await search({ page: "99" })).toEqual({
      status: 200,
      ids: [],
      total: 1051,
    });
  });

  test.each([
    ["이름", "학교1050", ["t1050"]],
    ["소속코드", "sm1049", ["t1049"]],
    ["예약 문자", '%,()"', []],
  ])("%s 검색은 첫 쪽 밖의 기관도 찾는다", async (_label, q, ids) => {
    expect(await search({ q })).toEqual({
      status: 200,
      ids,
      total: ids.length,
    });
  });

  test.each(["0", "1.5", "3abc"])("page=%s 이면 400 이다", async (page) => {
    expect((await search({ page })).status).toBe(400);
  });

  test("대행 권한이 없으면 403 이고 읽지 않는다", async () => {
    state.permissions = [];

    expect((await search({})).status).toBe(403);
    expect(state.db?.calls).toEqual([]);
  });
});
