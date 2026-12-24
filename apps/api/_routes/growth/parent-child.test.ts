// GET /api/growth/parent-child: Hono 라우트를 루트 앱으로 부른다. 학부모와 승인된 자녀의 연결만 통과시킨다.
// DB 는 호출한 필터를 기록하는 가짜(adminRoute.testkit)로 바꾸고, 성공 본문은 계약 스키마로 읽는다.

import { parentChildResponse } from "@winning/shared/growth/parent-child.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  callRoute,
  callsOf,
  createRecorder,
  firstQuery,
  problemCode,
  type Respond,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ supabase: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.supabase,
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/growth/parent-child" };
const PARENT = "11111111-1111-4111-8111-111111111111";
const CHILD = "22222222-2222-4222-8222-222222222222";

function setup(tables: Record<string, Respond>) {
  const recorder = createRecorder(tables);
  kit.supabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: PARENT } }, error: null }),
    },
    from: recorder.from,
  };
  return recorder;
}

const link: Respond = () => ({ data: { status: "approved" }, error: null });
const noLink: Respond = () => ({ data: null, error: null });
const child: Respond = () => ({ data: { name: "김하늘" }, error: null });

beforeEach(() => {
  kit.supabase = null;
});

describe("GET /api/growth/parent-child", () => {
  test("승인된 연결이면 자녀 이름을 준다", async () => {
    const recorder = setup({ parent_child_links: link, profiles: child });
    const res = await callRoute(route, { query: { childId: CHILD } });
    expect(res.status).toBe(200);
    expect(parentChildResponse.parse(res.body)).toEqual({
      childName: "김하늘",
    });
    const eqs = callsOf(firstQuery(recorder, "parent_child_links"), "eq").map(
      (call) => call.args,
    );
    expect(eqs).toEqual(
      expect.arrayContaining([
        ["parent_id", PARENT],
        ["student_id", CHILD],
        ["status", "approved"],
      ]),
    );
    expect(callsOf(firstQuery(recorder, "profiles"), "eq")[0]?.args).toEqual([
      "id",
      CHILD,
    ]);
  });

  test("이름이 비어 있으면 null 로 준다", async () => {
    setup({
      parent_child_links: link,
      profiles: () => ({ data: { name: null }, error: null }),
    });
    const res = await callRoute(route, { query: { childId: CHILD } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ childName: null });
  });

  test("연결이 없거나 승인 전이면 403 NOT_LINKED 이고 자녀 프로필은 읽지 않는다", async () => {
    const recorder = setup({ parent_child_links: noLink, profiles: child });
    const res = await callRoute(route, { query: { childId: CHILD } });
    expect(res.status).toBe(403);
    expect(problemCode(res.body)).toBe("NOT_LINKED");
    expect(recorder.queries.some((q) => q.table === "profiles")).toBe(false);
  });

  test("childId 가 uuid 가 아니면 400 이다", async () => {
    setup({ parent_child_links: link, profiles: child });
    const res = await callRoute(route, { query: { childId: "x" } });
    expect(res.status).toBe(400);
    expect(problemCode(res.body)).toBe("VALIDATION_FAILED");
  });

  test("Authorization 이 없으면 401 이다", async () => {
    setup({});
    const res = await callRoute(route, {
      query: { childId: CHILD },
      headers: { authorization: "" },
    });
    expect(res.status).toBe(401);
  });

  test("GET 이 아니면 405 와 Allow 를 준다", async () => {
    setup({});
    const res = await callRoute(route, { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe("GET, HEAD");
  });
});
