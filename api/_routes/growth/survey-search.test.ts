// GET /api/growth/survey-search: Hono 라우트를 루트 앱으로 부른다. 브라우저가 색인 뷰를 직접 읽던 검색을 서버가 같은 쿼리로 한다.

import { surveySearchResponse } from "@winning/shared/growth/survey-search.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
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

const route = { app, path: "/api/growth/survey-search" };

function setup(tables: Record<string, Respond>) {
  const recorder = createRecorder(tables);
  kit.supabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
    },
    from: recorder.from,
  };
  return recorder;
}

beforeEach(() => {
  kit.supabase = null;
});

describe("GET /api/growth/survey-search", () => {
  test("대학은 입력을 정규화해 대학 색인 뷰의 university_key 로 거른다", async () => {
    const recorder = setup({
      admission_result_university_index: () => ({
        data: [
          { university_name: "고려대" },
          { university_name: "고려대(세종)" },
        ],
        error: null,
      }),
    });
    const res = await callRoute(route, {
      query: { kind: "university", term: "고려대학교" },
    });
    expect(res.status).toBe(200);
    expect(surveySearchResponse.parse(res.body)).toEqual({
      items: ["고려대", "고려대(세종)"],
    });
    const query = firstQuery(recorder, "admission_result_university_index");
    expect(argsOf(query, "select")).toEqual(["university_name"]);
    expect(argsOf(query, "ilike")).toEqual(["university_key", "%고려대%"]);
    expect(argsOf(query, "order")).toEqual([
      "university_name",
      { ascending: true },
    ]);
    expect(argsOf(query, "limit")).toEqual([400]);
  });

  test("학과는 학과 색인 뷰에서 읽고 중복 이름은 한 번만 준다", async () => {
    const recorder = setup({
      admission_result_department_index: () => ({
        data: [
          { department_name: "경영학과" },
          { department_name: "경영학과" },
          { department_name: "경영학부" },
        ],
        error: null,
      }),
    });
    const res = await callRoute(route, {
      query: { kind: "department", term: " 경영 " },
    });
    expect(res.body).toEqual({ items: ["경영학과", "경영학부"] });
    const query = firstQuery(recorder, "admission_result_department_index");
    expect(argsOf(query, "ilike")).toEqual(["department_name", "%경영%"]);
  });

  test("검색어의 % _ 는 이스케이프해서 건다", async () => {
    const recorder = setup({
      admission_result_department_index: () => ({ data: [], error: null }),
    });
    await callRoute(route, { query: { kind: "department", term: "a%b_c" } });
    expect(
      argsOf(
        firstQuery(recorder, "admission_result_department_index"),
        "ilike",
      ),
    ).toEqual(["department_name", "%a\\%b\\_c%"]);
  });

  test("결과는 12개까지 준다", async () => {
    setup({
      admission_result_department_index: () => ({
        data: Array.from({ length: 30 }, (_, i) => ({
          department_name: `학과${i}`,
        })),
        error: null,
      }),
    });
    const res = await callRoute(route, {
      query: { kind: "department", term: "학" },
    });
    expect((res.body as { items: string[] }).items).toHaveLength(12);
  });

  test("정규화하면 비는 검색어는 DB 를 읽지 않고 빈 목록을 준다", async () => {
    const recorder = setup({});
    const res = await callRoute(route, {
      query: { kind: "university", term: "   " },
    });
    expect(res.body).toEqual({ items: [] });
    expect(recorder.queries).toEqual([]);
  });

  test("DB 오류는 500 이다", async () => {
    setup({
      admission_result_department_index: () => ({
        data: null,
        error: { message: "boom" },
      }),
    });
    const res = await callRoute(route, {
      query: { kind: "department", term: "경영" },
    });
    expect(res.status).toBe(500);
  });

  test.each([
    ["알 수 없는 종류", { kind: "major", term: "a" }],
    ["종류 없음", { term: "a" }],
    ["검색어 없음", { kind: "department" }],
    ["검색어가 100자 초과", { kind: "department", term: "가".repeat(101) }],
  ])("%s 이면 400 이다", async (_name, query) => {
    const recorder = setup({});
    const res = await callRoute(route, { query });
    expect(res.status).toBe(400);
    expect(problemCode(res.body)).toBe("VALIDATION_FAILED");
    expect(recorder.queries).toEqual([]);
  });

  test("Authorization 이 없으면 401, GET 이 아니면 405 다", async () => {
    setup({});
    const unauth = await callRoute(route, {
      query: { kind: "department", term: "a" },
      headers: { authorization: "" },
    });
    expect(unauth.status).toBe(401);
    const post = await callRoute(route, { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.allow).toBe("GET, HEAD");
  });
});
