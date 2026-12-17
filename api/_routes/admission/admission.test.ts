// 입결, 모집요강, 공개 설정, 목표 대학 검색 공개 읽기 라우트. 로그인 없이 읽고 활성 행만 준다(RLS 거울).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createRecordingDb,
  hasCall,
  type RecordedQuery,
} from "#api/_lib/publicRead.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { admission } from "#api/_routes/admission/app.js";

const app = createRootApp().route("/api/admission", admission);

let queries: RecordedQuery[] = [];

function setup(results: Record<string, { data: unknown; error?: unknown }>) {
  const fake = createRecordingDb(results);
  state.db = fake.client;
  queries = fake.queries;
}

const get = async (url: string) => {
  const res = await app.request(url);
  return { status: res.status, body: await res.json() };
};

beforeEach(() => setup({}));

describe("입결", () => {
  test("대학과 모집단위 인덱스는 뷰에서 이름순으로 읽는다", async () => {
    setup({
      admission_result_university_index: {
        data: [{ university_key: "u", university_name: "가", dept_count: 3 }],
      },
      admission_result_department_index: {
        data: [{ department_key: "d", department_name: "나", tracks: null }],
      },
    });
    expect((await get("/api/admission/result-universities")).body).toEqual({
      items: [{ university_key: "u", university_name: "가", dept_count: 3 }],
    });
    await get("/api/admission/result-departments?universityKey=u");
    expect(hasCall(queries[1], "eq", "university_key", "u")).toBe(true);
    expect((await get("/api/admission/result-departments")).status).toBe(400);
  });

  test("상세 행은 활성, 대학, 학과, 연도 축으로 거르고 세 열로 정렬한다", async () => {
    setup({ admission_results: { data: [{ result_year: 2025 }] } });
    const { status } = await get(
      "/api/admission/result-rows?universityKey=u&departmentKey=d&years=2024,2025",
    );
    expect(status).toBe(200);
    const q = queries[0];
    expect(hasCall(q, "eq", "is_active", true)).toBe(true);
    expect(hasCall(q, "eq", "university_key", "u")).toBe(true);
    expect(hasCall(q, "eq", "department_key", "d")).toBe(true);
    expect(hasCall(q, "in", "result_year", [2024, 2025])).toBe(true);
    expect(q?.calls.filter(([m]) => m === "order").map((c) => c[1])).toEqual([
      "main_track",
      "admission_track",
      "result_year",
    ]);
    const select = q?.calls.find(([m]) => m === "select")?.[1];
    expect(String(select).split(",")).toHaveLength(13);
  });

  test("연도 형식이 틀리거나 키가 없으면 400", async () => {
    const bad = [
      "universityKey=u&departmentKey=d&years=abc",
      "universityKey=u&years=2025",
    ];
    for (const query of bad) {
      expect((await get(`/api/admission/result-rows?${query}`)).status).toBe(
        400,
      );
    }
    expect(queries).toHaveLength(0);
  });

  test("뜨는 학과는 활성 행만 limit 만큼, 기본 12", async () => {
    setup({ trending_departments: { data: [] } });
    await get("/api/admission/result-trending");
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);
    expect(hasCall(queries[0], "limit", 12)).toBe(true);
  });
});

describe("공개 설정", () => {
  test("app-setting 은 허용한 키만 읽고 행이 없으면 null", async () => {
    setup({ app_settings: { data: [{ value: true }] } });
    expect(
      (await get("/api/admission/app-setting?key=signup_enabled")).body,
    ).toEqual({ value: true });
    setup({ app_settings: { data: [] } });
    expect(
      (await get("/api/admission/app-setting?key=signup_enabled")).body,
    ).toEqual({ value: null });
    expect((await get("/api/admission/app-setting?key=secret")).status).toBe(
      400,
    );
  });

  test("app-setting 은 온라인문의 스위치 qna_board_enabled 도 읽는다", async () => {
    setup({ app_settings: { data: [{ value: true }] } });
    expect(
      (await get("/api/admission/app-setting?key=qna_board_enabled")).body,
    ).toEqual({ value: true });
  });

  test("active-year 는 숫자를 주고 없거나 숫자가 아니면 404", async () => {
    setup({ app_settings: { data: [{ value: 2027 }] } });
    expect((await get("/api/admission/active-year")).body).toEqual({
      year: 2027,
    });
    setup({ app_settings: { data: [] } });
    expect((await get("/api/admission/active-year")).status).toBe(404);
    setup({ app_settings: { data: [{ value: "x" }] } });
    expect((await get("/api/admission/active-year")).status).toBe(404);
  });
});

describe("모집요강", () => {
  test("대학과 자료 목록은 활성 행만 읽는다", async () => {
    setup({});
    await get("/api/admission/guideline-universities");
    await get("/api/admission/guideline-resource-index?year=2027");
    expect(queries.map((q) => q.table)).toEqual([
      "admission_universities",
      "admission_university_resource_index",
    ]);
    for (const q of queries)
      expect(hasCall(q, "eq", "is_active", true)).toBe(true);
    expect(hasCall(queries[1], "eq", "admission_year", 2027)).toBe(true);
  });

  test("본문 한 행은 고른 열만, 활성 조건과 함께 읽고 없으면 404", async () => {
    setup({ admission_university_resources: { data: [{ id: "r1" }] } });
    const ok = await get(
      "/api/admission/guideline-resource?id=3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b&columns=id,selection_method_html",
    );
    expect(ok.body).toEqual({ item: { id: "r1" } });
    expect(hasCall(queries[0], "select", "id,selection_method_html")).toBe(
      true,
    );
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);

    setup({ admission_university_resources: { data: [] } });
    expect(
      (
        await get(
          "/api/admission/guideline-resource?id=3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b&columns=id",
        )
      ).status,
    ).toBe(404);
  });

  test("id 가 uuid 가 아니면 400 이고 읽지 않는다", async () => {
    const res = await get(
      "/api/admission/guideline-resource?id=not-a-uuid&columns=id",
    );
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(queries).toHaveLength(0);
  });

  test("화면이 보여 주지 않는 내부 열은 400 이다", async () => {
    for (const columns of [
      "id,memo",
      "source_name",
      "source_version",
      "detail_status",
      "selection_method_html,matched_hwp_name",
    ]) {
      const res = await get(
        `/api/admission/guideline-resource?id=3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b&columns=${encodeURIComponent(columns)}`,
      );
      expect(res.status).toBe(400);
    }
    expect(queries).toHaveLength(0);
  });

  test("본문, 문서, 링크 열은 받는다", async () => {
    setup({ admission_university_resources: { data: [{ id: "r1" }] } });
    const columns =
      "id,selection_method,selection_method_html,selection_method_json,recruitment_result_html,jungsi_guideline_url,official_source_url";
    const res = await get(
      `/api/admission/guideline-resource?id=3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b&columns=${encodeURIComponent(columns)}`,
    );
    expect(res.status).toBe(200);
    expect(hasCall(queries[0], "select", columns)).toBe(true);
  });

  test("열 이름이 아닌 문자열은 400 이다", async () => {
    for (const columns of ["id,(select)", "*", "a:b", "id;drop"]) {
      const res = await get(
        `/api/admission/guideline-resource?id=3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b&columns=${encodeURIComponent(columns)}`,
      );
      expect(res.status).toBe(400);
    }
    expect(queries).toHaveLength(0);
  });
});

describe("목표 대학 검색", () => {
  test("검색어의 %, _, 역슬래시를 이스케이프하고 활성 normal 행만 읽는다", async () => {
    setup({ goal_university_cuts: { data: [] } });
    await get(
      `/api/admission/university-search?term=${encodeURIComponent("a%_\\b")}`,
    );
    const q = queries[0];
    expect(hasCall(q, "eq", "is_active", true)).toBe(true);
    expect(hasCall(q, "eq", "cut_type", "normal")).toBe(true);
    expect(hasCall(q, "ilike", "university_name", "%a\\%\\_\\\\b%")).toBe(true);
    expect(hasCall(q, "limit", 500)).toBe(true);
    expect((await get("/api/admission/university-search?term=")).status).toBe(
      400,
    );
  });

  test("괄호, 쉼표, 별표, 따옴표가 든 검색어는 글자 그대로 찾는다", async () => {
    setup({ goal_university_cuts: { data: [] } });
    await get(
      `/api/admission/university-search?term=${encodeURIComponent('연세대학교(미래),*"')}`,
    );
    expect(
      hasCall(queries[0], "ilike", "university_name", '%연세대학교(미래),*"%'),
    ).toBe(true);
  });

  test("학과는 정확 일치, 빈 값과 중복을 뺀 이름 목록이다", async () => {
    setup({
      goal_university_cuts: {
        data: [
          { department_name: "국문" },
          { department_name: " 국문 " },
          { department_name: null },
          { department_name: "영문" },
        ],
      },
    });
    const { body } = await get(
      `/api/admission/university-departments?name=${encodeURIComponent("고려대")}`,
    );
    expect(body).toEqual({ items: ["국문", "영문"] });
    expect(hasCall(queries[0], "eq", "university_name", "고려대")).toBe(true);
    expect(hasCall(queries[0], "eq", "is_active", true)).toBe(true);
  });
});
