// 게시판, 칼럼, 합격사례 공개 읽기 라우트. 로그인 없이 읽고(anon 도 읽던 공개 자료), 비활성 행은 어디서도 나가지 않는다(RLS 거울).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createRecordingDb,
  hasCall,
  type RecordedQuery,
} from "#api/_lib/publicRead.testkit.js";

const state = vi.hoisted(() => ({
  db: null as unknown,
  viewer: null as unknown,
  viewerArgs: [] as unknown[],
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

vi.mock("#api/_lib/board/viewerClient.js", () => ({
  createSupabaseViewerClient: (viewer: unknown) => {
    state.viewerArgs.push(viewer);
    return state.viewer;
  },
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { board } from "#api/_routes/board/app.js";

const app = createRootApp().route("/api/board", board);

let queries: RecordedQuery[] = [];
let rpcCalls: { name: string; args: unknown }[] = [];

function setup(results: Parameters<typeof createRecordingDb>[0]) {
  const fake = createRecordingDb(results);
  state.db = fake.client;
  queries = fake.queries;
  rpcCalls = fake.rpcCalls;
}

const get = async (url: string) => {
  const res = await app.request(url);
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  state.viewerArgs = [];
  const viewer = createRecordingDb({});
  state.viewer = viewer.client;
  setup({});
});

describe("GET /api/board/rows", () => {
  test("활성 글만 고정, 순서, 최신순으로 읽는다", async () => {
    setup({ notices: { data: [{ id: "n1", title: "공지" }] } });
    const { status, body } = await get("/api/board/rows?source=notices");
    expect(status).toBe(200);
    expect(body).toEqual({ items: [{ id: "n1", title: "공지" }] });
    expect(queries[0]?.table).toBe("notices");
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);
    expect(
      queries[0]?.calls.filter(([m]) => m === "order").map((c) => c[1]),
    ).toEqual(["is_pinned", "sort_order", "created_at"]);
  });

  test("허용 목록 밖 테이블은 400 이고 DB 를 건드리지 않는다", async () => {
    const { status, body } = await get("/api/board/rows?source=profiles");
    expect(status).toBe(400);
    expect(body.code).toBe("VALIDATION_FAILED");
    expect(queries).toHaveLength(0);
  });
});

describe("POST /api/board/view", () => {
  const ID = "7f3b0c1e-3a0b-4c3e-9d0e-0a1b2c3d4e5f";
  const post = async (headers: Record<string, string>, body: unknown) => {
    const res = await app.request("/api/board/view", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const GOOD = {
    "x-forwarded-for": "203.0.113.9, 10.0.0.1",
    "x-time-zone": "Asia/Seoul",
    "user-agent": "ua-test",
  };

  test("보는 사람의 IP 를 실은 클라이언트로 RPC 를 부른다", async () => {
    const viewer = createRecordingDb({});
    state.viewer = viewer.client;
    const { status, body } = await post(GOOD, { source: "notices", id: ID });
    expect(status).toBe(200);
    expect(body).toEqual({ view_count: 7 });
    expect(state.viewerArgs).toEqual([{ ip: "203.0.113.9" }]);
    expect(viewer.rpcCalls).toEqual([
      {
        name: "increment_board_view",
        args: { p_source: "notices", p_id: ID, p_tz: "Asia/Seoul" },
      },
    ]);
    expect(rpcCalls).toHaveLength(0);
  });

  test("x-vercel-forwarded-for 가 있으면 그 IP 를 싣는다", async () => {
    const { status } = await post(
      { ...GOOD, "x-vercel-forwarded-for": "203.0.113.50" },
      { source: "notices", id: ID },
    );
    expect(status).toBe(200);
    expect(state.viewerArgs).toEqual([{ ip: "203.0.113.50" }]);
  });

  test("IP 가 없으면 400 으로 닫는다", async () => {
    const { "x-forwarded-for": _omit, ...noIp } = GOOD;
    const { status } = await post(noIp, { source: "notices", id: ID });
    expect(status).toBe(400);
    expect(state.viewerArgs).toHaveLength(0);
  });

  test("시간대 헤더가 없으면 400 TIME_ZONE_REQUIRED", async () => {
    const { "x-time-zone": _omit, ...noZone } = GOOD;
    const { status, body } = await post(noZone, { source: "notices", id: ID });
    expect(status).toBe(400);
    expect(body.code).toBe("TIME_ZONE_REQUIRED");
  });

  test("uuid 가 아닌 id 와 허용 밖 source 는 400", async () => {
    expect((await post(GOOD, { source: "notices", id: "7" })).status).toBe(400);
    expect((await post(GOOD, { source: "profiles", id: ID })).status).toBe(400);
  });

  test("BRD-002 교육칼럼 조회도 센다", async () => {
    const viewer = createRecordingDb({});
    state.viewer = viewer.client;
    const { status } = await post(GOOD, { source: "galleries", id: ID });
    expect(status).toBe(200);
    expect(viewer.rpcCalls[0]?.args).toMatchObject({ p_source: "galleries" });
  });

  test("교육칼럼은 목록 source 가 아니다", async () => {
    const { status } = await get("/api/board/rows?source=galleries");
    expect(status).toBe(400);
    expect(queries).toHaveLength(0);
  });
});

describe("칼럼", () => {
  test("카테고리는 활성 label 만 정렬해 준다", async () => {
    setup({ column_categories: { data: [{ label: "A" }, { label: "B" }] } });
    const { body } = await get("/api/board/column-categories");
    expect(body).toEqual({ items: ["A", "B"] });
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);
  });

  test("목록은 활성 행만 최신순이다", async () => {
    setup({ galleries: { data: [{ id: "g1" }] } });
    const { body } = await get("/api/board/columns");
    expect(body).toEqual({ items: [{ id: "g1" }] });
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);
    expect(
      hasCall(queries[0], "order", "created_at", { ascending: false }),
    ).toBe(true);
  });

  test("id 가 uuid 가 아니면 400 이고 읽지 않는다", async () => {
    const res = await get("/api/board/column?id=not-a-uuid");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
    expect(queries).toHaveLength(0);
  });

  test("한 건은 활성 조건을 걸고, 없으면 404", async () => {
    setup({ galleries: { data: [{ id: "g1", title: "t" }] } });
    expect(
      (await get("/api/board/column?id=3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"))
        .body,
    ).toEqual({
      item: { id: "g1", title: "t" },
    });
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);
    expect(
      hasCall(queries[0], "eq", "id", "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"),
    ).toBe(true);

    setup({ galleries: { data: [] } });
    const missing = await get(
      "/api/board/column?id=9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
    );
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe("NOT_FOUND");
  });
});

describe("합격사례", () => {
  test("category 가 있으면 그 글만, 없으면 수시와 정시를 함께 읽는다", async () => {
    setup({ admission_posts: { data: [{ id: 1, category: "susi" }] } });
    await get("/api/board/admission-cases?category=susi");
    expect(hasCall(queries[0], "eq", "category", "susi")).toBe(true);
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);

    setup({ admission_posts: { data: [] } });
    await get("/api/board/admission-cases");
    expect(hasCall(queries[0], "in", "category", ["susi", "jungsi"])).toBe(
      true,
    );
  });

  test("한 건은 숫자 id 와 활성 조건이고, 없으면 404, 숫자가 아니면 400", async () => {
    setup({ admission_posts: { data: [{ id: 5 }] } });
    expect((await get("/api/board/admission-case?id=5")).body).toEqual({
      item: { id: 5 },
    });
    expect(hasCall(queries[0], "eq", "id", 5)).toBe(true);
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);

    setup({ admission_posts: { data: [] } });
    expect((await get("/api/board/admission-case?id=5")).status).toBe(404);
    expect((await get("/api/board/admission-case?id=abc")).status).toBe(400);
  });

  test("합격률은 scope 로 표를 고르고 모르는 scope 는 수시정시 표다", async () => {
    setup({});
    await get("/api/board/acceptance-rates?scope=special-highschool");
    expect(queries[0]?.table).toBe("special_highschool_acceptance_rates");
    await get("/api/board/acceptance-rates?scope=other");
    await get("/api/board/acceptance-rates");
    expect(queries[1]?.table).toBe("admission_acceptance_rates");
    expect(queries[2]?.table).toBe("admission_acceptance_rates");
    expect(hasCall(queries[1], "eq", "is_active", true)).toBe(true);
  });

  test("특목고 사례는 10건씩 DB 가 나누고 유일한 열로 정렬을 끝낸다", async () => {
    setup({
      special_highschool_cases: { data: [{ id: "c11" }], count: 11 },
    });
    const { body } = await get("/api/board/special-highschool-cases?page=2");
    expect(body).toMatchObject({ items: [{ id: "c11" }], total: 11 });
    const list = queries[0];
    expect(hasCall(list, "range", 10, 19)).toBe(true);
    expect(list?.calls.filter(([m]) => m === "order").map((c) => c[1])).toEqual(
      ["sort_order", "year", "created_at", "id"],
    );
    expect(list?.calls[0]).toEqual([
      "select",
      "id, school_type, school_name, year, student_name, result_label, middle_school",
      { count: "exact", head: false },
    ]);
  });

  test("특목고 사례의 없는 쪽은 빈 items 와 실제 total 이고, 잘못된 page 는 400", async () => {
    setup({
      special_highschool_cases: (query) => ({
        data: hasCall(query, "range", 0, 0) ? [{ id: "c1" }] : [],
        count: 11,
      }),
    });
    const url = "/api/board/special-highschool-cases?page=";
    expect((await get(`${url}9`)).body).toMatchObject({
      items: [],
      total: 11,
    });
    for (const bad of ["0", "1.5", "3abc"]) {
      expect((await get(`${url}${bad}`)).status).toBe(400);
    }
  });

  test("특목고 사례의 학교 유형은 서버 조건으로 거르고, 탭 목록은 따로 센다", async () => {
    setup({
      special_highschool_cases: (query) => ({
        data: [],
        // 과학고 사례는 첫 쪽 밖에만 있다.
        count:
          hasCall(query, "eq", "school_type", "외고") ||
          hasCall(query, "eq", "school_type", "과학고")
            ? 1
            : 0,
      }),
    });
    const { body } = await get(
      `/api/board/special-highschool-cases?type=${encodeURIComponent("외고")}`,
    );
    expect(body.types).toEqual(["외고", "과학고"]);
    expect(hasCall(queries[0], "eq", "school_type", "외고")).toBe(true);
    expect(
      (await get("/api/board/special-highschool-cases?type=x")).status,
    ).toBe(400);
  });

  test("로고와 특목고 사례도 활성 행만 읽는다", async () => {
    setup({ special_highschool_cases: { data: [], count: 0 } });
    await get("/api/board/admission-case-logos");
    await get("/api/board/special-highschool-cases");
    expect(new Set(queries.map((q) => q.table))).toEqual(
      new Set(["admission_case_logos", "special_highschool_cases"]),
    );
    for (const query of queries) {
      expect(hasCall(query, "eq", "is_active", true)).toBe(true);
    }
  });

  test("DB 오류는 problem 500 이다", async () => {
    setup({ galleries: { data: null, error: new Error("boom") } });
    const { status, body } = await get("/api/board/columns");
    expect(status).toBe(500);
    expect(body.code).toBe("INTERNAL_ERROR");
  });
});
