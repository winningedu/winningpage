// 학습진단 입결 읽기 4개 라우트(대학, 학과, 전형 행, 컷). 옛 브라우저 호출의 필터와 컷 고르기를 그대로 지킨다.
// 로그인 없이 읽고(anon 도 읽던 공개 자료), 비활성 행은 어디서도 나가지 않는다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFakeDb,
  createFakeSupabase,
} from "#api/_lib/fakeSupabase.testkit.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { admissionCuts } from "#api/_routes/diagnosis/admission-cuts.js";
import { admissionDepartments } from "#api/_routes/diagnosis/admission-departments.js";
import { admissionTracks } from "#api/_routes/diagnosis/admission-tracks.js";
import { admissionUniversities } from "#api/_routes/diagnosis/admission-universities.js";

const base = {
  university_key: "u1",
  department_key: "d1",
  main_track: "교과",
  admission_track: "일반전형",
  subject_reflection: null,
  is_active: true,
  variant_seq: 0,
};

function setup(rows: Record<string, unknown>[]) {
  state.db = createFakeSupabase(
    createFakeDb({
      tables: {
        admission_results: rows,
        admission_result_university_index: [
          { university_key: "u2", university_name: "나대학" },
          { university_key: "u1", university_name: "가대학" },
        ],
        admission_result_department_index: [
          {
            university_key: "u1",
            department_key: "d2",
            department_name: "나학과",
          },
          {
            university_key: "u1",
            department_key: "d1",
            department_name: "가학과",
          },
          {
            university_key: "u2",
            department_key: "d9",
            department_name: "다른대학 학과",
          },
        ],
      },
    }),
  );
}

const app = createRootApp()
  .route("/api/diagnosis/admission-universities", admissionUniversities)
  .route("/api/diagnosis/admission-departments", admissionDepartments)
  .route("/api/diagnosis/admission-tracks", admissionTracks)
  .route("/api/diagnosis/admission-cuts", admissionCuts);

const get = async (url: string) => {
  const res = await app.request(url);
  return { status: res.status, body: await res.json() };
};

const CUT_URL =
  "/api/diagnosis/admission-cuts?universityKey=u1&departmentKey=d1&mainTrack=교과&admissionTrack=일반전형";

beforeEach(() => setup([]));

describe("admission-universities", () => {
  test("로그인 없이 이름순 목록을 받는다", async () => {
    const res = await get("/api/diagnosis/admission-universities");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        { university_key: "u1", university_name: "가대학" },
        { university_key: "u2", university_name: "나대학" },
      ],
    });
  });
});

describe("admission-departments", () => {
  test("그 대학의 학과만 이름순으로 받는다", async () => {
    const res = await get(
      "/api/diagnosis/admission-departments?universityKey=u1",
    );
    expect(res.body).toEqual({
      items: [
        { department_key: "d1", department_name: "가학과" },
        { department_key: "d2", department_name: "나학과" },
      ],
    });
  });

  test("universityKey 가 없으면 400", async () => {
    expect((await get("/api/diagnosis/admission-departments")).status).toBe(
      400,
    );
  });
});

describe("admission-tracks", () => {
  test("활성 행의 고른 열만 준다", async () => {
    setup([
      { ...base, result_year: 2025, grade_50: 2.1, grade_70: 2.9 },
      {
        ...base,
        result_year: 2024,
        grade_50: 2.3,
        grade_70: null,
        is_active: false,
      },
      {
        ...base,
        result_year: 2025,
        grade_50: 5,
        grade_70: 6,
        department_key: "d2",
      },
    ]);
    const res = await get(
      "/api/diagnosis/admission-tracks?universityKey=u1&departmentKey=d1",
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          result_year: 2025,
          main_track: "교과",
          admission_track: "일반전형",
          subject_reflection: null,
          grade_50: 2.1,
          grade_70: 2.9,
        },
      ],
    });
  });

  test("departmentKey 가 없으면 400", async () => {
    expect(
      (await get("/api/diagnosis/admission-tracks?universityKey=u1")).status,
    ).toBe(400);
  });
});

describe("admission-cuts", () => {
  test("컷이 있는 가장 최근 연도 행을 고른다", async () => {
    setup([
      { ...base, result_year: 2024, grade_50: 2.4, grade_70: 3.1 },
      { ...base, result_year: 2025, grade_50: 2.1, grade_70: 2.9 },
      { ...base, result_year: 2026, grade_50: null, grade_70: null },
    ]);
    const res = await get(CUT_URL);
    expect(res.body).toEqual({
      cut: { cut50: 2.1, cut70: 2.9, finalAvg: null, year: 2025 },
    });
  });

  test("같은 연도는 variant_seq 가 작은 행을 고른다", async () => {
    setup([
      {
        ...base,
        result_year: 2025,
        grade_50: 3.3,
        grade_70: 4,
        variant_seq: 1,
      },
      {
        ...base,
        result_year: 2025,
        grade_50: 2.1,
        grade_70: 2.9,
        variant_seq: 0,
      },
    ]);
    expect((await get(CUT_URL)).body).toEqual({
      cut: { cut50: 2.1, cut70: 2.9, finalAvg: null, year: 2025 },
    });
  });

  test("한쪽 컷만 있어도 고르고 없는 쪽은 null 이다", async () => {
    setup([{ ...base, result_year: 2025, grade_50: 2.1, grade_70: null }]);
    expect((await get(CUT_URL)).body).toEqual({
      cut: { cut50: 2.1, cut70: null, finalAvg: null, year: 2025 },
    });
  });

  test("컷 있는 행이 없으면 200 cut null 이다(오류가 아니다)", async () => {
    setup([{ ...base, result_year: 2025, grade_50: null, grade_70: null }]);
    expect(await get(CUT_URL)).toEqual({ status: 200, body: { cut: null } });
  });

  test("비활성 행과 다른 전형 행은 보지 않는다", async () => {
    setup([
      {
        ...base,
        result_year: 2025,
        grade_50: 1,
        grade_70: 1,
        is_active: false,
      },
      {
        ...base,
        result_year: 2025,
        grade_50: 1,
        grade_70: 1,
        admission_track: "다른전형",
      },
    ]);
    expect((await get(CUT_URL)).body).toEqual({ cut: null });
  });

  test("subjectReflection 을 생략하면 null 행만, 주면 같은 값 행만 본다", async () => {
    setup([
      { ...base, result_year: 2025, grade_50: 2, grade_70: 3 },
      {
        ...base,
        result_year: 2025,
        grade_50: 4,
        grade_70: 5,
        subject_reflection: "국영수",
      },
    ]);
    expect((await get(CUT_URL)).body).toEqual({
      cut: { cut50: 2, cut70: 3, finalAvg: null, year: 2025 },
    });
    const withReflection = await get(
      `${CUT_URL}&subjectReflection=${encodeURIComponent("국영수")}`,
    );
    expect(withReflection.body).toEqual({
      cut: { cut50: 4, cut70: 5, finalAvg: null, year: 2025 },
    });
  });

  test("네 키 중 하나라도 없으면 400", async () => {
    expect(
      (
        await get(
          "/api/diagnosis/admission-cuts?universityKey=u1&departmentKey=d1&mainTrack=교과",
        )
      ).status,
    ).toBe(400);
  });
});
