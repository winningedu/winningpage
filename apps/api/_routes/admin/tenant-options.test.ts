// GET /api/admin/tenant-options 계약 검증. 배너 노출 대상 select 가 쓰는 소속 목록이다.
// 경계는 예전 tenants select RLS 와 같은 tenants 보기 권한이다.

import { tenantOptionsSchema } from "@winning/shared/tenant-options/contract.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createAdminFake,
  firstQuery,
} from "#api/_lib/adminRoute.testkit.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";
import { keywordOr } from "#api/_lib/db/koreanPattern.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  fake: null as unknown,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.fake ?? createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/tenant-options" };

const get = (method = "GET", query: Record<string, string> = {}) =>
  callRoute(handler, { method, query });

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";

// consoleTestKit 은 or 를 모르므로 조건을 보는 테스트만 호출을 기록하는 가짜를 쓴다.
function recordTenants(level: string | null = "view") {
  const fake = createAdminFake({
    permissions: level ? [{ resource_key: "tenants", level }] : [],
    tables: { tenants: () => ({ data: [], error: null }) },
  });
  kit.fake = fake;
  return fake;
}

function grant(resource_key: string, level: "view" | "edit") {
  kit.state.rpc.fn_admin_effective_permissions = () => ({
    data: [{ resource_key, level }],
    error: null,
  });
}

beforeEach(() => {
  kit.fake = null;
  kit.state = createKitState();
  kit.state.rows.profiles = () => ({ role: "admin" });
  kit.state.rows.tenants = () => [
    { id: "t-1", name: "가 학원", org_type: "academy", is_catch_all: false },
    { id: "t-2", name: "나 학원", org_type: "school", is_catch_all: true },
  ];
  grant("tenants", "view");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/tenant-options", () => {
  test("id, 이름, 기관 유형, 기타 여부를 이름순으로 돌려준다", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        {
          id: "t-1",
          name: "가 학원",
          org_type: "academy",
          is_catch_all: false,
        },
        { id: "t-2", name: "나 학원", org_type: "school", is_catch_all: true },
      ],
    });
    expect(kit.state.orders).toEqual([{ table: "tenants", column: "name" }]);
    expect(kit.state.reads.find((x) => x.table === "tenants")?.select).toBe(
      "id, name, org_type, is_catch_all",
    );
  });

  test("배너 수정 권한만 있고 tenants 권한이 없으면 403 이고 읽지 않는다", async () => {
    grant("banners", "edit");

    const r = await get();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
    expect(kit.state.reads.some((x) => x.table === "tenants")).toBe(false);
  });

  test("응답이 브라우저가 검증하는 계약 스키마를 통과한다", async () => {
    const r = await get();

    expect(tenantOptionsSchema.safeParse(r.body).success).toBe(true);
  });

  test("응답에 no-store 가 실린다", async () => {
    const r = await get();

    expect(r.headers["cache-control"]).toBe("no-store");
  });

  test("GET 이외의 메서드는 405 이고 Allow 가 GET, HEAD 다", async () => {
    const r = await get("POST");

    expect(r.status).toBe(405);
    expect(r.body).toMatchObject({ code: "METHOD_NOT_ALLOWED" });
    expect(r.headers.allow).toBe("GET, HEAD");
    expect(kit.state.reads.some((x) => x.table === "tenants")).toBe(false);
  });

  test.each(["ㅈㄷㅊ", "부산"])(
    "q=%s 는 name 에 keywordOr 조건으로 걸고 이름순을 지킨다",
    async (q) => {
      const fake = recordTenants();

      const r = await get("GET", { q });

      expect(r.status).toBe(200);
      const query = firstQuery(fake, "tenants");
      expect(argsOf(query, "or")).toEqual([keywordOr(q, { text: ["name"] })]);
      expect(argsOf(query, "order")).toEqual(["name"]);
      expect(argsOf(query, "in")).toBeUndefined();
    },
  );

  test("q 가 25자를 넘으면 잘라서 찾는다", async () => {
    const fake = recordTenants();

    await get("GET", { q: "가".repeat(26) });

    expect(argsOf(firstQuery(fake, "tenants"), "or")).toEqual([
      keywordOr("가".repeat(25), { text: ["name"] }),
    ]);
  });

  test("ids 는 그 id 의 기관만 읽는다", async () => {
    const fake = recordTenants();

    const r = await get("GET", { ids: `${TENANT_A},${TENANT_B}` });

    expect(r.status).toBe(200);
    const query = firstQuery(fake, "tenants");
    expect(argsOf(query, "in")).toEqual(["id", [TENANT_A, TENANT_B]]);
    expect(argsOf(query, "or")).toBeUndefined();
  });

  test.each(["", "t-1", `${TENANT_A},x`])(
    "ids=%j 는 400 이고 읽지 않는다",
    async (ids) => {
      const fake = recordTenants();

      const r = await get("GET", { ids });

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
      expect(fake.queries.some((x) => x.table === "tenants")).toBe(false);
    },
  );

  test("q 와 ids 가 없으면 조건을 걸지 않는다", async () => {
    const fake = recordTenants();

    await get();

    const query = firstQuery(fake, "tenants");
    expect(argsOf(query, "or")).toBeUndefined();
    expect(argsOf(query, "in")).toBeUndefined();
  });

  const queries: Record<string, string>[] = [
    {},
    { q: "부산" },
    { ids: TENANT_A },
    { ids: "x" },
  ];

  test.each(queries)(
    "tenants 보기 권한이 없으면 %j 도 403 이고 읽지 않는다",
    async (query) => {
      const fake = recordTenants(null);

      const r = await get("GET", query);

      expect(r.status).toBe(403);
      expect(fake.queries.some((x) => x.table === "tenants")).toBe(false);
    },
  );
});
