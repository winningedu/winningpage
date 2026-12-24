// /api/site/* 공개 콘텐츠 읽기: 옛 브라우저 호출의 필터와 열, 로그인 없는 접근, 소속 목록 rpc 를 지킨다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createAuthAdmin,
  createUserClient,
  GOOD_TOKEN,
  kit,
} from "#api/_lib/mypage/mypage.testkit.js";

type Call = [method: string, args: unknown[]];
interface Read {
  table: string;
  chain: Call[];
}

const db = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  reads: [] as { table: string; chain: [string, unknown[]][] }[],
  errors: {} as Record<string, { message: string }>,
}));

function adminClient() {
  return {
    ...createAuthAdmin(),
    from: (table: string) => {
      const read: Read = { table, chain: [] };
      db.reads.push(read);
      let single = false;
      const builder: Record<string, unknown> = {};
      for (const method of [
        "select",
        "eq",
        "in",
        "is",
        "or",
        "order",
        "limit",
      ]) {
        builder[method] = (...args: unknown[]) => {
          read.chain.push([method, args]);
          return builder;
        };
      }
      builder.maybeSingle = () => {
        single = true;
        return builder;
      };
      // biome-ignore lint/suspicious/noThenProperty: 쿼리 빌더 thenable 모킹
      builder.then = (resolve: (v: unknown) => unknown) => {
        const rows = db.rows[table] ?? [];
        return Promise.resolve(
          resolve(
            db.errors[table]
              ? { data: null, error: db.errors[table] }
              : { data: single ? (rows[0] ?? null) : rows, error: null },
          ),
        );
      };
      return builder;
    },
  };
}

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => adminClient(),
}));

vi.mock("#api/_lib/supabaseUser.js", () => ({
  createSupabaseUserClient: (token: string) => createUserClient(token),
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { site } from "#api/_routes/site/app.js";

const app = createRootApp().route("/api/site", site);

const get = async (path: string, headers: Record<string, string> = {}) => {
  const res = await app.request(`/api/site${path}`, { headers });
  return { status: res.status, body: await res.json() };
};

const chainOf = (table: string) =>
  db.reads.find((read) => read.table === table)?.chain ?? [];

beforeEach(() => {
  db.rows = {};
  db.reads = [];
  db.errors = {};
  kit.reset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("로그인 없이 읽는 목록", () => {
  test("배너는 활성 행만 sort_order 순으로 고른 열만 준다", async () => {
    db.rows.banners = [{ id: 1, title: "t", image_url: null }];
    const res = await get("/banners");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [{ id: 1, title: "t", image_url: null }],
    });
    expect(chainOf("banners")).toEqual([
      [
        "select",
        [
          "id, title, highlight, image_url, button_text, button_link, sort_order, is_active, display_seconds, start_date, end_date, tenant_id",
        ],
      ],
      ["eq", ["is_active", true]],
      ["order", ["sort_order", { ascending: true }]],
    ]);
  });

  test("팝업은 오늘이 노출 기간 안인 활성 행만 건다", async () => {
    db.rows.popups = [];
    const res = await get("/popups?today=2026-12-01");
    expect(res.status).toBe(200);
    expect(chainOf("popups")).toContainEqual(["eq", ["is_active", true]]);
    expect(chainOf("popups")).toContainEqual([
      "or",
      ["start_date.is.null,start_date.lte.2026-12-01"],
    ]);
    expect(chainOf("popups")).toContainEqual([
      "or",
      ["end_date.is.null,end_date.gte.2026-12-01"],
    ]);
  });

  // 스쿨멘토와 위닝 본 사이트의 화면은 site 를 보내지 않는다.
  test.each([
    ["위닝", "", "본 사이트"],
    ["스쿨멘토", "", "본 사이트"],
    ["프리미엄", "&site=premium", "프리미엄"],
  ])(
    "팝업: %s 화면의 요청은 그 대상 사이트만 읽는다",
    async (_, query, target) => {
      const res = await get(`/popups?today=2026-12-01${query}`);
      expect(res.status).toBe(200);
      expect(chainOf("popups")).toContainEqual(["eq", ["target_site", target]]);
    },
  );

  const SITES = [
    ["위닝", ""],
    ["프리미엄", "&site=premium"],
    ["스쿨멘토", ""],
  ] as const;
  const VIEWERS = [
    ["비로그인", null],
    ["학생", "student"],
    ["학부모", "parent"],
    ["컨설턴트", "teacher"],
  ] as const;
  const signedIn = { Authorization: `Bearer ${GOOD_TOKEN}` };

  const roleFilter = () =>
    chainOf("popups").filter(([, args]) => String(args[0]).includes("role"));
  const onlyEveryone = [["is", ["target_role", null]]];
  const forRole = (role: string) => [
    ["or", [`target_role.is.null,target_role.eq.${role}`]],
  ];

  test.each(
    SITES.flatMap(([siteName, query]) =>
      VIEWERS.map(([viewer, role]) => [siteName, viewer, query, role] as const),
    ),
  )(
    "팝업: %s 화면의 %s 은(는) 모두용과 자기 역할 것만 읽는다",
    async (_, __, query, role) => {
      db.rows.profiles = [{ member_type: role }];
      const res = await get(
        `/popups?today=2026-12-01${query}`,
        role ? signedIn : {},
      );
      expect(res.status).toBe(200);
      expect(roleFilter()).toEqual(role ? forRole(role) : onlyEveryone);
    },
  );

  test("팝업: 요청 값과 헤더로 역할을 속여도 로그인 정보의 역할만 쓴다", async () => {
    db.rows.profiles = [{ member_type: "student" }];
    await get("/popups?today=2026-12-01&role=teacher&target_role=teacher", {
      ...signedIn,
      "X-Role": "teacher",
    });
    expect(roleFilter()).toEqual(forRole("student"));
    expect(chainOf("profiles")).toContainEqual(["eq", ["id", "me"]]);
  });

  test("팝업: 못 믿는 토큰은 401 이 아니라 비로그인으로 본다", async () => {
    const res = await get("/popups?today=2026-12-01&role=teacher", {
      Authorization: "Bearer forged",
    });
    expect(res.status).toBe(200);
    expect(roleFilter()).toEqual(onlyEveryone);
  });

  test("팝업: 역할을 읽지 못하면 빈 목록이 아니라 오류다", async () => {
    db.errors.profiles = { message: "boom" };
    const res = await get("/popups?today=2026-12-01", signedIn);
    expect(res.status).toBe(500);
  });

  test("팝업: 역할별 응답이 공유 캐시에 남지 않게 한다", async () => {
    const res = await app.request("/api/site/popups?today=2026-12-01");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });

  test("팝업 today 가 날짜 모양이 아니면 400 이다", async () => {
    const res = await get("/popups?today=x,y");
    expect(res.status).toBe(400);
    expect(db.reads).toEqual([]);
  });

  test("회사소식 미리보기는 limit 을 걸고 고른 열만 읽는다", async () => {
    db.rows.company_news = [];
    const res = await get("/company-news-previews?limit=5");
    expect(res.status).toBe(200);
    expect(chainOf("company_news")).toContainEqual(["limit", [5]]);
    expect(chainOf("company_news")[0]).toEqual([
      "select",
      ["id, title, created_at, is_pinned, sort_order, category"],
    ]);
  });

  test("활성 조건을 거는 목록은 모두 is_active = true 로 읽는다", async () => {
    const paths: [string, string][] = [
      ["/program-categories", "program_categories"],
      ["/home-side-banners?today=2026-12-01", "home_side_banners"],
      ["/university-acceptances", "university_acceptances"],
      ["/notice-previews?limit=3", "notices"],
      ["/faqs", "faqs"],
      ["/footer-operator-images", "footer_operator_images"],
      ["/page-contents", "page_contents"],
      ["/coupons", "coupons"],
      ["/home-mentors", "home_mentor_strategies"],
      ["/banners", "banners"],
    ];
    for (const [path, table] of paths) {
      db.reads = [];
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(chainOf(table), path).toContainEqual(["eq", ["is_active", true]]);
    }
  });

  test("CPN-05#3.1 CPN-03#3.12 쿠폰 안내는 자동발급(가입, 첫 주문, 30일 이후), 지정 발행, 코드 발행, 서비스 제공(CPN-02#4.15) 쿠폰을 빼고 id, title, valid_until 만 읽는다", async () => {
    await get("/coupons");
    expect(chainOf("coupons")).toEqual([
      ["select", ["id, title, valid_until"]],
      ["eq", ["is_active", true]],
      ["eq", ["grant_on_signup", false]],
      ["eq", ["grant_on_first_order", false]],
      ["eq", ["grant_after_30_days", false]],
      ["is", ["target_type", null]],
      ["is", ["code_shape", null]],
      ["eq", ["benefit_type", "discount"]],
      ["order", ["min_amount", { ascending: true }]],
    ]);
  });

  test("멘토는 consent=1 일 때만 동의 확인 칸을 읽는다", async () => {
    await get("/home-mentors");
    const plain = chainOf("home_mentor_strategies")[0];
    expect(String(plain?.[1][0])).not.toContain("consent_confirmed");
    db.reads = [];
    await get("/home-mentors?consent=1");
    expect(String(chainOf("home_mentor_strategies")[0]?.[1][0])).toContain(
      "consent_confirmed",
    );
  });

  test("홈 섹션 제목과 책자 페이지는 활성 조건 없이 읽는다(RLS 가 using true)", async () => {
    await get("/home-section-copy");
    await get("/premium-book-pages");
    expect(chainOf("home_section_copy")).toEqual([
      ["select", ["section_key, eyebrow, title_main, title_sub"]],
    ]);
    expect(chainOf("premium_book_pages")).toEqual([
      ["select", ["id, sort_order, image_url"]],
      ["order", ["sort_order", { ascending: true }]],
    ]);
  });

  test("약관은 코드 목록과 활성 조건으로 읽고 codes 가 없으면 400 이다", async () => {
    db.rows.terms = [{ code: "a", title: "t" }];
    const res = await get("/terms?codes=a, b");
    expect(res.status).toBe(200);
    expect(chainOf("terms")).toContainEqual(["in", ["code", ["a", "b"]]]);
    expect(chainOf("terms")).toContainEqual(["eq", ["is_active", true]]);
    expect((await get("/terms")).status).toBe(400);
  });

  test("상품은 serviceKey 가 있을 때만 서비스를 좁히고 활성 행만 준다", async () => {
    await get("/products");
    expect(chainOf("products")).not.toContainEqual([
      "eq",
      ["service_key", "goal"],
    ]);
    db.reads = [];
    await get("/products?serviceKey=goal");
    expect(chainOf("products")).toContainEqual(["eq", ["is_active", true]]);
    expect(chainOf("products")).toContainEqual(["eq", ["service_key", "goal"]]);
  });

  test("PRD-ORD.1 순서 값이 같은 상품은 먼저 만든 상품이 앞이다", async () => {
    await get("/products");
    expect(
      chainOf("products").filter(([method]) => method === "order"),
    ).toEqual([
      ["order", ["service_sort_order", { ascending: true }]],
      ["order", ["sort_order", { ascending: true }]],
      ["order", ["created_at", { ascending: true }]],
    ]);
  });
});

describe("세부 페이지 한 건", () => {
  test("slug 와 활성 조건으로 한 건을 준다", async () => {
    db.rows.page_contents = [{ slug: "company-intro", title: "소개" }];
    const res = await get("/page-content?slug=company-intro");
    expect(res.status).toBe(200);
    expect(chainOf("page_contents")).toContainEqual([
      "eq",
      ["slug", "company-intro"],
    ]);
    expect(chainOf("page_contents")).toContainEqual([
      "eq",
      ["is_active", true],
    ]);
  });

  test("없으면 404, slug 가 없으면 400 이다", async () => {
    expect((await get("/page-content?slug=none")).status).toBe(404);
    expect((await get("/page-content")).status).toBe(400);
  });
});

describe("matched-tenant-ids", () => {
  const AUTH = { authorization: `Bearer ${GOOD_TOKEN}` };

  test("토큰이 없으면 401 이다", async () => {
    expect((await get("/matched-tenant-ids")).status).toBe(401);
    expect(kit.calls).toEqual([]);
  });

  test("호출자 토큰의 클라이언트로 rpc 를 불러 목록을 준다", async () => {
    kit.rpc.fn_matched_tenant_ids = { data: ["t1", "t2"], error: null };
    const res = await get("/matched-tenant-ids", AUTH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ids: ["t1", "t2"],
      isGeneralCustomer: false,
    });
    expect(kit.calls).toEqual([
      {
        token: GOOD_TOKEN,
        kind: "rpc",
        name: "fn_matched_tenant_ids",
        args: {},
        chain: [],
      },
    ]);
  });

  test("studentProfileId 를 rpc 인자로 넘긴다", async () => {
    const id = "6f1c1b0e-9c1a-4f6e-8d55-1d3f2a8b7c10";
    await get(`/matched-tenant-ids?studentProfileId=${id}`, AUTH);
    expect(kit.calls[0]?.args).toEqual({ p_student_profile_id: id });
  });

  test.each([
    ["기관이 없으면 참", [], [], true],
    ["기타만이면 참", ["t1"], [true], true],
    ["조달청이면 거짓", ["t2"], [false], false],
    ["기타와 조달청이면 거짓", ["t1", "t2"], [true, false], false],
  ])("일반 고객 여부: %s", async (_name, ids, catchAll, expected) => {
    kit.rpc.fn_matched_tenant_ids = { data: ids, error: null };
    db.rows.tenants = catchAll.map((is_catch_all) => ({ is_catch_all }));
    const res = await get("/matched-tenant-ids", AUTH);
    expect(res.body).toEqual({ ids, isGeneralCustomer: expected });
  });

  test("내 기관이 없으면 tenants 를 읽지 않는다", async () => {
    kit.rpc.fn_matched_tenant_ids = { data: [], error: null };
    await get("/matched-tenant-ids", AUTH);
    expect(db.reads).toEqual([]);
  });

  test("내 기관의 is_catch_all 만 읽는다", async () => {
    kit.rpc.fn_matched_tenant_ids = { data: ["t1"], error: null };
    await get("/matched-tenant-ids", AUTH);
    expect(chainOf("tenants")).toEqual([
      ["select", ["is_catch_all"]],
      ["in", ["id", ["t1"]]],
    ]);
  });

  test("tenants 를 못 읽으면 일반 고객으로 보지 않고 500 이다", async () => {
    kit.rpc.fn_matched_tenant_ids = { data: ["t1"], error: null };
    db.errors.tenants = { message: "boom" };
    const res = await get("/matched-tenant-ids", AUTH);
    expect(res.status).toBe(500);
  });

  test("uuid 가 아닌 studentProfileId 는 400 이다", async () => {
    expect(
      (await get("/matched-tenant-ids?studentProfileId=x", AUTH)).status,
    ).toBe(400);
    expect(kit.calls).toEqual([]);
  });
});

describe("상품 목록의 노출 마감 일자", () => {
  // PRD-04#7.4: 브라우저가 마감된 소속 상품을 내리려면 마감 일자를 받아야 한다.
  test("상품 행에 노출 마감 일자를 함께 읽는다", async () => {
    await get("/products");
    const select = chainOf("products").find(([method]) => method === "select");
    expect(String(select?.[1][0]).split(", ")).toContain("display_ends_on");
  });
});
