// GET /api/diagnosis/reports 와 GET /api/diagnosis/report: 옛 브라우저 RLS(diagnosis_reports select own linked admin)와 같은 행 범위.
// 본인, 승인된 연결의 학부모, 관리자만 읽고, 그 밖은 목록은 빈 배열, 한 건은 404 로 같다(존재 여부를 알리지 않는다).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
  type FakeDb,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({
  db: null as unknown,
  viewer: null as null | string,
}));

vi.mock("#api/_lib/httpAuth.js", () => ({
  resolveUser: async () =>
    state.viewer
      ? { userId: state.viewer, user: { id: state.viewer }, token: "t" }
      : null,
}));
vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { report } from "#api/_routes/diagnosis/report.js";
import { reports } from "#api/_routes/diagnosis/reports.js";

const STUDENT = "22222222-2222-4222-8222-222222222222";
const PARENT = "11111111-1111-4111-8111-111111111111";
const STRANGER = "33333333-3333-4333-8333-333333333333";
const ATTEMPT = "44444444-4444-4444-8444-444444444444";

let db: FakeDb;

function setup(
  opts: {
    linked?: boolean;
    // 반대 방향 연결: 리포트 주인(STUDENT)이 학부모이고 보는 사람(PARENT)이 자녀다.
    reverse?: boolean;
    viewerRole?: string;
    // 학부모 판정 DB 함수. 프리미엄이 아닌 학생에게는 늘 참이다.
    judge?: (args: Record<string, unknown>) => boolean;
  } = {},
) {
  db = createFakeDb({
    tables: {
      parent_child_links: opts.linked
        ? [
            {
              parent_id: opts.reverse ? STUDENT : PARENT,
              student_id: opts.reverse ? PARENT : STUDENT,
              status: "approved",
            },
          ]
        : [],
      diagnosis_reports: [
        {
          attempt_id: ATTEMPT,
          profile_id: STUDENT,
          created_at: "2026-11-01T00:00:00Z",
          diagnosed_at: "2026-11-01T00:00:00Z",
          schema_version: "v3",
          payload: { pages: [] },
          snapshot: {},
        },
        {
          attempt_id: "55555555-5555-4555-8555-555555555555",
          profile_id: STUDENT,
          created_at: "2026-11-02T00:00:00Z",
          diagnosed_at: "2026-11-02T00:00:00Z",
          schema_version: "v3",
          payload: { pages: [] },
          snapshot: {},
        },
      ],
      profiles: [
        { id: STUDENT, role: "student" },
        { id: PARENT, role: opts.viewerRole ?? "parent" },
        { id: STRANGER, role: opts.viewerRole ?? "parent" },
      ],
    },
    rpcs: {
      fn_premium_parent_can_view: opts.judge ?? (() => true),
      fn_is_linked_pair: (args) =>
        opts.linked === true &&
        ((args.p_a === PARENT && args.p_b === STUDENT) ||
          (args.p_b === PARENT && args.p_a === STUDENT)),
    },
  });
  state.db = createFakeSupabase(db);
}

const app = createRootApp()
  .route("/api/diagnosis/reports", reports)
  .route("/api/diagnosis/report", report);

const judged = () =>
  db.rpcCalls
    .filter((call) => call.name === "fn_premium_parent_can_view")
    .map((call) => call.args);

const get = async (url: string) => {
  const res = await app.request(url, {
    headers: { authorization: "Bearer t" },
  });
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  state.viewer = null;
  setup();
});

describe("GET /api/diagnosis/reports", () => {
  test("로그인이 없으면 401", async () => {
    const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
    expect(res.status).toBe(401);
  });

  test("본인은 최신순 목록을 받고 payload 는 없다", async () => {
    state.viewer = STUDENT;
    const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          attempt_id: "55555555-5555-4555-8555-555555555555",
          diagnosed_at: "2026-11-02T00:00:00Z",
          schema_version: "v3",
        },
        {
          attempt_id: ATTEMPT,
          diagnosed_at: "2026-11-01T00:00:00Z",
          schema_version: "v3",
        },
      ],
    });
  });

  test("200 응답은 no-store 다", async () => {
    state.viewer = STUDENT;
    const res = await app.request(
      `/api/diagnosis/reports?profileId=${STUDENT}`,
      {
        headers: { authorization: "Bearer t" },
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("승인된 연결의 학부모는 자녀 목록을 받는다", async () => {
    setup({ linked: true });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
    expect(res.status).toBe(200);
    expect((res.body as { items: unknown[] }).items).toHaveLength(2);
  });

  test("학부모 목록은 created_at 구간으로 판정해 거짓인 행을 뺀다", async () => {
    setup({
      linked: true,
      judge: (args) =>
        !(
          String(args.p_from) <= "2026-11-02T00:00:00Z" &&
          String(args.p_to) >= "2026-11-02T00:00:00Z"
        ),
    });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
    expect(res.body).toEqual({
      items: [
        {
          attempt_id: ATTEMPT,
          diagnosed_at: "2026-11-01T00:00:00Z",
          schema_version: "v3",
        },
      ],
    });
    expect(judged()).toContainEqual({
      p_parent: PARENT,
      p_student: STUDENT,
      p_from: "2026-11-01T00:00:00Z",
      p_to: "2026-11-01T00:00:00Z",
    });
  });

  test("연결된 자녀가 학부모의 목록을 읽으면 판정 없이 전부 받는다", async () => {
    setup({ linked: true, reverse: true, judge: () => false });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
    expect((res.body as { items: unknown[] }).items).toHaveLength(2);
    expect(judged()).toEqual([]);
  });

  test("본인과 관리자는 판정 없이 전부 받는다", async () => {
    for (const [viewer, viewerRole] of [
      [STUDENT, "student"],
      [PARENT, "admin"],
    ] as const) {
      setup({ linked: true, viewerRole, judge: () => false });
      state.viewer = viewer;
      const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
      expect((res.body as { items: unknown[] }).items).toHaveLength(2);
      expect(judged()).toEqual([]);
    }
  });

  test("판정 조회가 실패하면 500 이다", async () => {
    setup({
      linked: true,
      judge: () => {
        throw new Error("down");
      },
    });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
    expect(res.status).toBe(500);
  });

  test("연결 없는 사람은 오류 없이 빈 목록이다(옛 RLS 와 같다)", async () => {
    state.viewer = STRANGER;
    const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
    expect(res).toEqual({ status: 200, body: { items: [] } });
  });

  test("관리자 4종 역할은 남의 목록을 받는다", async () => {
    for (const role of [
      "admin",
      "admin_basic",
      "admin_manager",
      "admin_master",
    ]) {
      setup({ viewerRole: role });
      state.viewer = PARENT;
      const res = await get(`/api/diagnosis/reports?profileId=${STUDENT}`);
      expect((res.body as { items: unknown[] }).items).toHaveLength(2);
    }
  });

  test("profileId 가 없거나 형식이 틀리면 400", async () => {
    state.viewer = STUDENT;
    expect((await get("/api/diagnosis/reports")).status).toBe(400);
    expect((await get("/api/diagnosis/reports?profileId=x")).status).toBe(400);
  });

  test("POST 는 405 와 Allow", async () => {
    const res = await app.request("/api/diagnosis/reports", { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});

describe("GET /api/diagnosis/report", () => {
  test("본인은 한 건 전체를 받는다", async () => {
    state.viewer = STUDENT;
    const res = await get(`/api/diagnosis/report?attemptId=${ATTEMPT}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      attempt_id: ATTEMPT,
      profile_id: STUDENT,
      payload: { pages: [] },
    });
  });

  test("200 응답은 no-store 다", async () => {
    state.viewer = STUDENT;
    const res = await app.request(
      `/api/diagnosis/report?attemptId=${ATTEMPT}`,
      {
        headers: { authorization: "Bearer t" },
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("승인된 연결의 학부모는 자녀 한 건을 받는다", async () => {
    setup({ linked: true });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/report?attemptId=${ATTEMPT}`);
    expect(res.status).toBe(200);
  });

  test("판정이 거짓인 학부모는 403 이고 본문에 리포트가 없다", async () => {
    setup({ linked: true, judge: () => false });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/report?attemptId=${ATTEMPT}`);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "FORBIDDEN" });
    expect(res.body).not.toHaveProperty("payload");
  });

  test("연결된 자녀는 학부모의 한 건을 판정 없이 받는다", async () => {
    setup({ linked: true, reverse: true, judge: () => false });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/report?attemptId=${ATTEMPT}`);
    expect(res.status).toBe(200);
    expect(judged()).toEqual([]);
  });

  test("학부모 한 건의 판정 조회가 실패하면 500 이다", async () => {
    setup({
      linked: true,
      judge: () => {
        throw new Error("down");
      },
    });
    state.viewer = PARENT;
    const res = await get(`/api/diagnosis/report?attemptId=${ATTEMPT}`);
    expect(res.status).toBe(500);
  });

  test("남의 리포트와 없는 리포트는 같은 404 다", async () => {
    state.viewer = STRANGER;
    const other = await get(`/api/diagnosis/report?attemptId=${ATTEMPT}`);
    const missing = await get(
      "/api/diagnosis/report?attemptId=66666666-6666-4666-8666-666666666666",
    );
    expect(other.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(other.body).toEqual(missing.body);
  });

  test("로그인이 없으면 401, attemptId 형식이 틀리면 400", async () => {
    expect(
      (await get(`/api/diagnosis/report?attemptId=${ATTEMPT}`)).status,
    ).toBe(401);
    state.viewer = STUDENT;
    expect((await get("/api/diagnosis/report?attemptId=x")).status).toBe(400);
  });
});
