// GET /api/growth/reports: 목록, 상세, 학부모 열람. Hono 라우트를 루트 앱으로 부른다.
// DB 는 호출을 기록하는 가짜(adminRoute.testkit)로 바꾸고, 학부모 연결 확인은 parentAccess 를 가짜로 바꾼다.

import {
  childReportsListResponseSchema,
  reportDetailResponseSchema,
  reportsListResponseSchema,
} from "@winning/shared/growth/reports.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createAdminFake,
  type Query,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  linked: true,
  calls: [] as string[],
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

vi.mock("#api/_lib/growth/report/parentAccess.js", () => {
  class NotLinkedError extends Error {}
  return {
    NotLinkedError,
    assertParentOfChild: async () => {
      if (!kit.linked) throw new NotLinkedError("x");
    },
  };
});

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/growth/reports" };
const REPORT_ID = "123e4567-e89b-12d3-a456-426614174000";
const CHILD_ID = "223e4567-e89b-12d3-a456-426614174000";

const done = {
  id: REPORT_ID,
  status: "completed",
  current_step: 8,
  track: "고2",
  narrative_theme: "생명과학 탐구",
  grade_subthemes: null,
  stage: "탐색",
  axis_scores: null,
  consistency: null,
  sections: [],
  signals: null,
  issued_at: "2026-10-01T00:00:00Z",
  activity_ids: [],
  step_state: {},
  last_activity_at: "2026-10-02T00:00:00Z",
  created_at: "2026-09-01T00:00:00Z",
};

const draft = {
  ...done,
  id: "323e4567-e89b-12d3-a456-426614174000",
  status: "draft",
  current_step: 0,
  issued_at: null,
};

let reports: unknown[] = [];
let tzFails = false;
let judge: (args: Record<string, unknown>) => Result;
let judged: Record<string, unknown>[] = [];

const profiles = (query: Query): Result => {
  kit.calls.push(String(argsOf(query, "select")?.[0]));
  if (argsOf(query, "select")?.[0] === "time_zone") {
    return tzFails
      ? { data: null, error: { message: "tz down" } }
      : { data: { time_zone: "Asia/Seoul" }, error: null };
  }
  return { data: { name: "김자녀" }, error: null };
};

beforeEach(() => {
  reports = [done, draft];
  tzFails = false;
  kit.linked = true;
  kit.calls = [];
  judged = [];
  judge = () => ({ data: true, error: null });
  kit.admin = createAdminFake({
    permissions: [],
    rpcs: {
      fn_premium_parent_can_view: (args) => {
        judged.push(args);
        return judge(args);
      },
    },
    tables: {
      profiles,
      growth_reports: (query) => ({
        data:
          argsOf(query, "maybeSingle") !== undefined ||
          query.calls.some((c) => c.method === "maybeSingle")
            ? (reports.find((r) => (r as { id: string }).id === REPORT_ID) ??
              null)
            : reports,
        error: null,
      }),
      growth_plan_items: () => ({ data: [], error: null }),
      activity_records: () => ({ data: [], error: null }),
    },
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/growth/reports 목록", () => {
  test("완료 회차 목록과 미완 요약을 ok 필드 없이 주고 계약 스키마로 읽힌다", async () => {
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).not.toHaveProperty("ok");
    const parsed = reportsListResponseSchema.parse(r.body);
    expect(parsed.items.map((i) => i.id)).toEqual([REPORT_ID]);
    expect(parsed.open?.id).toBe(draft.id);
    expect(parsed.timeZone).toBe("Asia/Seoul");
  });

  test("reportId 형식이 틀리면 400 VALIDATION_FAILED", async () => {
    const r = await callRoute(route, { query: { reportId: "nope" } });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  test("POST 는 405 와 Allow", async () => {
    const r = await callRoute(route, { method: "POST" });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("GET, HEAD");
  });
});

describe("GET /api/growth/reports 학부모", () => {
  test("연결된 자녀의 목록은 child 와 함께 완료 회차만 준다", async () => {
    const r = await callRoute(route, { query: { childId: CHILD_ID } });
    expect(r.status).toBe(200);
    const parsed = childReportsListResponseSchema.parse(r.body);
    expect(parsed.child).toEqual({ id: CHILD_ID, name: "김자녀" });
    expect(r.body).toMatchObject({ open: null, archivedCount: 0 });
  });

  test("연결되지 않은 자녀는 403 NOT_LINKED", async () => {
    kit.linked = false;
    const r = await callRoute(route, { query: { childId: CHILD_ID } });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({
      code: "NOT_LINKED",
      detail: "연결된 자녀가 아니에요.",
    });
  });

  test("자녀의 미완 회차 상세는 404 REPORT_NOT_FOUND", async () => {
    reports = [{ ...draft, id: REPORT_ID }];
    const r = await callRoute(route, {
      query: { reportId: REPORT_ID, childId: CHILD_ID, view: "parent" },
    });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "REPORT_NOT_FOUND" });
  });
});

// 프리미엄이 아닌 학생은 DB 함수가 참이라 학부모 결과가 그대로다. 거짓이면 그 자료만 가린다.
describe("GET /api/growth/reports 학부모 판정", () => {
  const OLD_ID = "423e4567-e89b-12d3-a456-426614174000";
  const old = {
    ...done,
    id: OLD_ID,
    created_at: "2026-08-01T00:00:00Z",
    issued_at: null,
  };

  test("판정이 참이면 본인과 같은 항목을 주고, 자료 구간은 created_at 과 issued_at(비면 created_at)이다", async () => {
    reports = [done, old];
    const self = await callRoute(route);
    expect(judged).toEqual([]);
    const parent = await callRoute(route, { query: { childId: CHILD_ID } });
    expect((parent.body as { items: unknown }).items).toEqual(
      (self.body as { items: unknown }).items,
    );
    // 모두 열려 있으면 감싸는 구간 한 번으로 끝난다.
    expect(judged).toEqual([
      {
        p_parent: "admin-1",
        p_student: CHILD_ID,
        p_from: old.created_at,
        p_to: done.issued_at,
      },
    ]);
  });

  test("목록은 판정이 거짓인 회차를 뺀다", async () => {
    reports = [done, old];
    judge = (args) => ({
      data: !(
        String(args.p_from) <= done.created_at &&
        String(args.p_to) >= done.created_at
      ),
      error: null,
    });
    const r = await callRoute(route, { query: { childId: CHILD_ID } });
    expect(r.status).toBe(200);
    const parsed = childReportsListResponseSchema.parse(r.body);
    expect(parsed.items.map((i) => i.id)).toEqual([OLD_ID]);
    // 감싸는 구간이 막히면 회차마다 created_at 과 issued_at(비면 created_at)으로 묻는다.
    expect(judged.slice(1)).toEqual(
      [
        [done.created_at, done.issued_at],
        [old.created_at, old.created_at],
      ].map(([p_from, p_to]) => ({
        p_parent: "admin-1",
        p_student: CHILD_ID,
        p_from,
        p_to,
      })),
    );
  });

  test("목록의 판정 조회가 실패하면 500 이다", async () => {
    judge = () => ({ data: null, error: { message: "down" } });
    const r = await callRoute(route, { query: { childId: CHILD_ID } });
    expect(r.status).toBe(500);
  });

  test("한 회차는 판정이 참이면 주고 거짓이면 403 이다", async () => {
    reports = [done];
    const query = { reportId: REPORT_ID, childId: CHILD_ID };
    expect((await callRoute(route, { query })).status).toBe(200);
    judge = () => ({ data: false, error: null });
    const r = await callRoute(route, { query });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "FORBIDDEN" });
    expect(r.body).not.toHaveProperty("report");
  });

  test("한 회차의 판정 조회가 실패하면 500 이다", async () => {
    reports = [done];
    judge = () => ({ data: null, error: { message: "down" } });
    const r = await callRoute(route, {
      query: { reportId: REPORT_ID, childId: CHILD_ID },
    });
    expect(r.status).toBe(500);
  });

  test("본인이 학부모용 보기를 열면 판정하지 않는다", async () => {
    reports = [done];
    const r = await callRoute(route, {
      query: { reportId: REPORT_ID, view: "parent" },
    });
    expect(r.status).toBe(200);
    expect(judged).toEqual([]);
  });
});

describe("GET /api/growth/reports?reportId 상세", () => {
  test("완료 회차 상세를 계약 스키마로 준다", async () => {
    reports = [done];
    const r = await callRoute(route, { query: { reportId: REPORT_ID } });
    expect(r.status).toBe(200);
    const parsed = reportDetailResponseSchema.parse(r.body);
    expect(parsed.report.id).toBe(REPORT_ID);
    expect(parsed.timeZone).toBe("Asia/Seoul");
  });

  test("없는 회차는 404 REPORT_NOT_FOUND", async () => {
    reports = [];
    const r = await callRoute(route, { query: { reportId: REPORT_ID } });
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: "REPORT_NOT_FOUND" });
  });

  test("미완 회차는 409 REPORT_NOT_COMPLETED 와 open 요약을 준다", async () => {
    reports = [{ ...draft, id: REPORT_ID }];
    const r = await callRoute(route, { query: { reportId: REPORT_ID } });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({
      code: "REPORT_NOT_COMPLETED",
      open: { id: REPORT_ID, status: "draft" },
    });
  });

  test("회차가 없으면 시간대 읽기는 시작하지 않는다", async () => {
    reports = [];
    await callRoute(route, { query: { reportId: REPORT_ID } });
    expect(kit.calls).toEqual([]);
  });
});
