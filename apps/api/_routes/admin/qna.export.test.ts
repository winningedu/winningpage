// GET /api/admin/qna/export 계약 검증. 같은 필터의 전체 행을 본문과 답변까지 주되 가리기 전 원문과 관리자 메모는 주지 않는다(계획 7 N10, 검토 15 N1).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  createAdminFake,
  problemCode,
} from "#api/_lib/adminRoute.testkit.js";
import {
  createQnaStore,
  introRow,
  postRow,
  type QnaStore,
  qnaTables,
} from "#api/_lib/qna/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { adminExportSchema } from "@winning/shared/qna/admin.js";
import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/admin/qna/export" };

let store: QnaStore;

function setup(level: string | null = "download") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "qnaPosts", level }] : [],
    tables: qnaTables(store),
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

const ASSIGNEE = "20000000-0000-4000-8000-000000000001";

beforeEach(() => {
  store = createQnaStore({
    profiles: [{ id: ASSIGNEE, name: "프로필 이름" }],
    admin_member_directory: [
      { profile_id: ASSIGNEE, member_name: "김본사", status: "active" },
    ],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/qna/export", () => {
  test("권한이 없으면 403", async () => {
    setup(null);
    const r = await callRoute(route);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
  });

  test("(A2) view 만 가진 관리자는 403 이고 글을 읽지 않는다", async () => {
    const admin = setup("view");
    const r = await callRoute(route);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
    expect(admin.queries.some((q) => q.table === "qna_posts")).toBe(false);
  });

  // 최고 관리자는 DB 함수가 전 메뉴 edit 을 준다.
  test.each([
    ["download 권한자", "download"],
    ["최고 관리자", "edit"],
  ])("(A2) %s 는 200", async (_who, level) => {
    setup(level);
    const r = await callRoute(route);
    expect(r.status).toBe(200);
  });

  test("본문과 답변을 주고 원문과 관리자 메모는 읽지도 주지도 않는다", async () => {
    store.qna_posts = [
      postRow({
        body: "엑셀 본문",
        answer_body: "엑셀 답변",
        answered_at: "2026-11-30T00:00:00+00:00",
        status: "answered",
        title: "가려진 제목",
        redacted_at: "2026-11-30T00:00:00+00:00",
        original_title: "원래 제목",
        original_body: "원래 본문",
        admin_memo: "비밀 메모",
      }),
      introRow({ assignee_id: ASSIGNEE }),
    ];
    const admin = setup();
    const r = await callRoute(route);
    expect(r.status).toBe(200);
    const body = adminExportSchema.parse(r.body);
    expect(body.items).toHaveLength(2);
    expect(body.items.find((item) => item.kind === "usage")).toMatchObject({
      body: "엑셀 본문",
      answerBody: "엑셀 답변",
      answeredAt: "2026-11-30T00:00:00.000Z",
      redacted: true,
      intro: null,
    });
    expect(body.items.find((item) => item.kind === "intro")).toMatchObject({
      assigneeName: "김본사",
      intro: { orgName: "한빛학원" },
    });
    expect(JSON.stringify(r.body)).not.toMatch(/원래|비밀 메모/);
    const selects = admin.queries
      .filter((q) => q.table === "qna_posts")
      .flatMap((q) => q.calls.filter((call) => call.method === "select"))
      .map((call) => String(call.args[0]));
    for (const select of selects) {
      expect(select).not.toMatch(/original|admin_memo/);
    }
  });

  test("필터를 적용하고 한 번에 읽는 한도를 넘는 행도 모두 준다", async () => {
    store.qna_posts = [
      ...Array.from({ length: 2100 }, () => postRow({ kind: "usage" })),
      introRow(),
    ];
    setup();
    const all = await callRoute(route);
    expect((all.body as { items: unknown[] }).items).toHaveLength(2101);
    const intro = await callRoute(route, { query: { kind: "intro" } });
    expect((intro.body as { items: unknown[] }).items).toHaveLength(1);
  });
});
