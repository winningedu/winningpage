// GET /api/admin/members 계약 검증. 회원 목록과 파생 필드(이용서비스, 소속 이름).

import { membersListSchema } from "@winning/shared/members/contract.js";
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
import { MEMBER_ID, seedMembersDb } from "#api/_lib/members/membersTestKit.js";

const kit = vi.hoisted(() => ({
  state: null as unknown as KitState,
  db: null as unknown as SectionDb,
}));

// 감사 행 적재까지 본다(전역 목을 푼다).
vi.unmock("#api/_lib/accessLog/adminWrite.js");

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createSectionAdmin(kit.state, kit.db),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/members" };

const get = (method = "GET", search = "") =>
  callRoute({ app, path: `${route.path}${search}` }, { method });
const list = async (search = "") =>
  (await get("GET", search)).body as {
    items: Record<string, unknown>[];
    total: number;
  };

const TABLES = {
  profiles: [
    {
      id: MEMBER_ID,
      name: "가 학생",
      tenant_id: "t-1",
      created_at: "2026-03-01T00:00:00Z",
    },
    {
      id: "m-2",
      name: "나 학생",
      tenant_id: null,
      created_at: "2026-05-01T00:00:00Z",
    },
  ],
  program_access: [
    { id: MEMBER_ID, program_key: "diagnose", access_status: "active" },
    { id: MEMBER_ID, program_key: "target", access_status: "active" },
    { id: MEMBER_ID, program_key: "growth", access_status: "expired" },
    { id: "m-2", program_key: "growth", access_status: "suspended" },
  ],
  tenants: [{ id: "t-1", name: "한빛 학원" }],
};

beforeEach(() => {
  kit.state = createKitState();
  kit.db = seedMembersDb(kit.state, "view", TABLES, "view");
});

describe("GET /api/admin/members", () => {
  test("view 권한이면 최신순 목록에 이용서비스와 소속 이름을 얹어 돌려준다", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(membersListSchema.safeParse(r.body).success).toBe(true);
    const items = (r.body as { items: Record<string, unknown>[] }).items;
    expect(items.map((x) => x.id)).toEqual(["m-2", MEMBER_ID, "admin-1"]);
    expect(items.find((x) => x.id === MEMBER_ID)).toMatchObject({
      name: "가 학생",
      service_labels: "diagnose, target",
      tenant_name: "한빛 학원",
    });
    expect(items.find((x) => x.id === "m-2")).toMatchObject({
      service_labels: "",
      tenant_name: "",
    });
    const read = kit.db.calls.find(
      (c) => c.table === "profiles" && c.op === "select" && c.orders.length > 0,
    );
    expect(read?.orders).toEqual([
      ["created_at", false],
      ["id", true],
    ]);
  });

  // 전 회원을 한 응답에 보내므로 화면이 쓰는 열만 읽는다(Vercel 응답 상한 4.5MB).
  test("profiles 는 화면과 내려받기가 쓰는 열만 읽는다", async () => {
    await get();

    const read = kit.db.calls.find(
      (c) => c.table === "profiles" && c.op === "select" && c.orders.length > 0,
    );
    expect(read?.columns?.split(", ")).toEqual([
      "id",
      "name",
      "username",
      "email",
      "phone",
      "landline",
      "guardian_phone",
      "member_type",
      "member_category",
      "birth_date",
      "school_name",
      "region",
      "tenant_id",
      "created_at",
    ]);
  });

  test("tenants 보기 권한이 없으면 tenant_name 은 null 이고 tenants 를 읽지 않는다", async () => {
    kit.db = seedMembersDb(kit.state, "view", TABLES);

    const r = await get();

    expect(r.status).toBe(200);
    const items = (r.body as { items: Record<string, unknown>[] }).items;
    expect(items.find((x) => x.id === MEMBER_ID)).toMatchObject({
      tenant_id: "t-1",
      tenant_name: null,
    });
    expect(kit.db.calls.some((c) => c.table === "tenants")).toBe(false);
  });

  test("권한 조회는 관리자 판정과 같은 요청 안에서 한 번만 한다", async () => {
    const r = await get();

    expect(r.status).toBe(200);
    expect(
      kit.state.events.filter(
        (e) => e === "rpc:fn_admin_effective_permissions",
      ),
    ).toHaveLength(1);
  });

  test("권한 조회가 실패하면 null 로 흘리지 않고 500 이다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.state.rpc.fn_admin_effective_permissions = () => ({
      data: null,
      error: { message: "boom" },
    });

    const r = await get();

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "INTERNAL_ERROR" });
  });

  test("members 권한이 없으면 403 이고 회원을 읽지 않는다", async () => {
    kit.db = seedMembersDb(kit.state, "none", TABLES);

    const r = await get();

    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
    expect(kit.db.calls.filter((c) => c.table !== "profiles")).toHaveLength(0);
  });

  test("다른 메뉴 권한만 있으면 403", async () => {
    seedMembersDbOther();
    const r = await get();
    expect(r.status).toBe(403);
  });

  test("읽기 오류는 500 INTERNAL_ERROR 이다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    kit.db.errors.push({
      table: "program_access",
      op: "select",
      error: { code: "42501" },
    });

    const r = await get();

    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ code: "INTERNAL_ERROR" });
  });

  test("GET 이외의 메서드는 405", async () => {
    const r = await get("POST");

    expect(r.status).toBe(405);
    expect(r.body).toMatchObject({ code: "METHOD_NOT_ALLOWED" });
    expect(r.headers.allow).toBe("GET, HEAD");
  });
});

describe("GET /api/admin/members 는 한 쪽씩 읽는다", () => {
  // 가입 시각이 모두 같아 id 로만 순서가 정해진다.
  const profiles = Array.from({ length: 45 }, (_, i) => ({
    id: `m-${String(44 - i).padStart(2, "0")}`,
    tenant_id: "t-1",
    created_at: "2026-02-01T00:00:00Z",
  }));

  test("20행과 전체 건수를 주고 program_access 와 tenants 는 그 쪽의 id 만 읽는다", async () => {
    kit.db = seedMembersDb(kit.state, "view", { ...TABLES, profiles }, "view");

    const second = await list("?page=2");

    expect(second.total).toBe(46);
    expect(second.items.map((x) => x.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => `m-${i + 20}`),
    );
    const read = (table: string) =>
      kit.db.calls.find((c) => c.table === table)?.filters;
    expect(read("program_access")).toEqual([
      ["id", "in", second.items.map((x) => x.id)],
    ]);
    expect(read("tenants")).toEqual([["id", "in", ["t-1"]]]);
  });

  test("끝을 넘은 쪽은 200 에 빈 목록과 실제 건수이고 잘못된 page 는 400 이다", async () => {
    kit.db = seedMembersDb(kit.state, "view", { ...TABLES, profiles });

    expect(await list("?page=9")).toEqual({ items: [], total: 46 });
    expect((await get("GET", "?page=0")).status).toBe(400);
  });
});

describe("GET /api/admin/members 검색과 가입유형", () => {
  const profiles = [
    {
      id: "m-kim",
      name: "김태운",
      username: "kim@kakao.test",
      email: "kim@kakao.test",
      phone: "010-1234-5678",
      guardian_phone: "010-2222-9999",
      member_type: "student",
      tenant_id: "t-1",
    },
    {
      id: "m-lee",
      name: "이학부모",
      username: "lee01",
      email: "lee@example.com",
      phone: "123-456",
      member_type: "parent",
    },
  ];
  const ids = async (query: string) =>
    (await list(`?${query}`)).items.map((x) => x.id);
  const q = (word: string) => ids(`q=${encodeURIComponent(word)}`);
  beforeEach(() => {
    kit.db = seedMembersDb(kit.state, "view", { ...TABLES, profiles }, "view");
  });

  test("이름(초성 포함), 아이디, 전화 뒤 4자리, 가입유형으로 DB 에서 거른다", async () => {
    expect(await q("ㄱㅌㅇ")).toEqual(["m-kim"]);
    expect(await q("kim@kakao")).toEqual(["m-kim"]);
    expect(await q("5678")).toEqual(["m-kim"]);
    expect(await q("9999")).toEqual(["m-kim"]);
    expect(await ids("type=parent")).toEqual(["m-lee"]);
  });

  test("가린 값(가운데 자리, 전체 번호, 7자리 미만, 이메일)으로는 찾지 못한다", async () => {
    for (const word of ["1234", "010-1234-5678", "3456", "lee@example.com"]) {
      expect(await q(word)).toEqual([]);
    }
  });

  test("내려받기는 목록과 같은 조건으로 거른다", async () => {
    kit.db = seedMembersDb(kit.state, "download", { ...TABLES, profiles });
    const exported = async (query: string) => {
      const path = `${route.path}/export?${query}`;
      const r = await callRoute({ app, path });
      return (r.body as { items: { id: string }[] }).items.map((x) => x.id);
    };

    expect(await exported("type=parent")).toEqual(["m-lee"]);
    expect(await exported("q=5678")).toEqual(["m-kim"]);
  });

  test("소속 이름은 tenants 보기 권한이 있을 때만 검색 조건이 된다", async () => {
    const conditions = async () => {
      await q("한빛");
      return kit.db.calls.filter((c) => c.table === "profiles").at(-1)
        ?.ors?.[0];
    };

    expect(await conditions()).toContain("tenant_id.in.(t-1)");

    kit.db = seedMembersDb(kit.state, "view", { ...TABLES, profiles });
    expect(await conditions()).not.toContain("tenant_id");
    expect(kit.db.calls.some((c) => c.table === "tenants")).toBe(false);
  });
});

// PostgREST 는 한 번에 1000행까지만 주므로 그 뒤의 행도 이어 읽어야 한다.
describe("GET /api/admin/members/export 는 1000행이 넘어도 전부 읽는다", () => {
  const num = (i: number) => String(i).padStart(4, "0");
  // 같은 가입 시각이 여럿이고 id 역순으로 넣어 두어, id 로 순서를 정하지 않으면 어긋난다.
  const many = Array.from({ length: 1005 }, (_, i) => ({
    id: `m-${num(1004 - i)}`,
    name: "학생",
    tenant_id: null,
    created_at: `2026-02-0${1 + (i % 5)}T00:00:00Z`,
  }));
  const items = async () => {
    const r = await callRoute({ app, path: `${route.path}/export` });
    expect(r.status).toBe(200);
    return (r.body as { items: Record<string, unknown>[] }).items;
  };

  test("회원을 최신순, 같은 시각은 id 순으로 빠짐과 겹침 없이 준다", async () => {
    kit.db = seedMembersDb(kit.state, "download", {
      ...TABLES,
      profiles: many,
    });
    const expected = [...many]
      .sort(
        (a, b) =>
          b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
      )
      .map((row) => row.id);

    const ids = (await items()).map((row) => row.id);

    expect(ids).toEqual([...expected, "admin-1"]);
  });

  test("1000행 뒤의 program_access 도 이용서비스에 나온다", async () => {
    const access = (id: string, program_key: string) => ({
      id,
      program_key,
      access_status: "active",
    });
    kit.db = seedMembersDb(kit.state, "download", {
      ...TABLES,
      program_access: [
        ...Array.from({ length: 1000 }, (_, i) =>
          access(`a-${num(i)}`, "growth"),
        ),
        access(MEMBER_ID.replace(/^./, "f"), "growth"),
        access("z-last", "target"),
      ],
      profiles: [{ id: "z-last", created_at: "2026-02-01T00:00:00Z" }],
    });

    const row = (await items()).find((x) => x.id === "z-last");

    expect(row).toMatchObject({ service_labels: "target" });
  });

  test("1000행 뒤의 소속도 이름이 나온다", async () => {
    kit.db = seedMembersDb(
      kit.state,
      "download",
      {
        ...TABLES,
        tenants: Array.from({ length: 1001 }, (_, i) => ({
          id: `t-${num(i)}`,
          name: `학원 ${i}`,
        })),
        profiles: [
          {
            id: "z-last",
            tenant_id: "t-1000",
            created_at: "2026-02-01T00:00:00Z",
          },
        ],
      },
      "view",
    );

    const row = (await items()).find((x) => x.id === "z-last");

    expect(row).toMatchObject({ tenant_name: "학원 1000" });
  });

  // 둘째 덩어리를 읽을 때 앞쪽에 행이 하나 생긴 것처럼 만든다. 경계의 행이 두 덩어리에 걸린다.
  const insertBetweenChunks = (table: string, row: object) => {
    const rows = kit.db.tables[table] as object[];
    let added = false;
    Object.defineProperty(kit.db.tables, table, {
      get: () => {
        const second = kit.db.calls.some(
          (c) => c.table === table && c.range?.[0] === 1000,
        );
        if (second && !added) added = rows.push(row) > 0;
        return rows;
      },
    });
  };

  test("읽는 사이 회원이 생겨도 같은 회원을 두 번 싣지 않고 기록의 행 수도 맞다", async () => {
    kit.db = seedMembersDb(kit.state, "download", {
      ...TABLES,
      profiles: [...many],
      admin_access_logs: [],
    });
    insertBetweenChunks("profiles", {
      id: "m-new",
      created_at: "2026-03-01T00:00:00Z",
    });

    const r = await callRoute({ app, path: `${route.path}/export` });
    const ids = (r.body as { items: { id: string }[] }).items.map((x) => x.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(1006);
    await vi.waitFor(() =>
      expect(kit.db.tables.admin_access_logs).toMatchObject([
        { row_count: 1006 },
      ]),
    );
  });

  test("읽는 사이 이용권이 생겨도 이용서비스를 두 번 적지 않는다", async () => {
    const access = (id: string, program_key: string) => ({
      id,
      program_key,
      access_status: "active",
    });
    kit.db = seedMembersDb(kit.state, "download", {
      ...TABLES,
      program_access: [
        ...Array.from({ length: 999 }, (_, i) =>
          access(`a-${num(i)}`, "growth"),
        ),
        access("m-last", "target"),
        access("z-other", "growth"),
      ],
      profiles: [{ id: "m-last", created_at: "2026-02-01T00:00:00Z" }],
    });
    insertBetweenChunks("program_access", access("0-new", "growth"));

    const row = (await items()).find((x) => x.id === "m-last");

    expect(row).toMatchObject({ service_labels: "target" });
  });
});

function seedMembersDbOther() {
  kit.state.rpc.fn_admin_effective_permissions = () => ({
    data: [{ resource_key: "tenants", level: "edit" }],
    error: null,
  });
}
