// /api/student-profile: 학생 본인 공용 프로필(이름 읽기, 쓰기, 학년 승급). 루트 앱으로 부른다.
// 범위: 언제나 토큰의 사용자 행만 읽고 쓴다(브라우저 RLS "own" 과 같다). 클라이언트가 보낸 profile_id 는 받지 않는다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  createRecorder,
  type Query,
  type Result,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({
  admin: null as unknown,
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { app } from "#api/_routes/app.js";

const USER = "11111111-1111-4111-8111-111111111111";

function fake(tables: Record<string, (query: Query) => Result>) {
  const recorder = createRecorder(tables);
  kit.admin = {
    auth: {
      getUser: async (token: string) =>
        token === "user-token"
          ? { data: { user: { id: USER } }, error: null }
          : { data: { user: null }, error: new Error("bad token") },
    },
    from: recorder.from,
    rpc: recorder.rpc,
  };
  return recorder;
}

const headers = { authorization: "Bearer user-token" };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/student-profile/name", () => {
  const route = { app, path: "/api/student-profile/name" };

  test("토큰이 없으면 401 이다", async () => {
    fake({});
    const res = await callRoute(route, { headers: { authorization: "" } });
    expect(res.status).toBe(401);
  });

  test("본인 profiles 행의 이름을 앞뒤 공백 없이 돌려준다", async () => {
    const recorder = fake({
      profiles: () => ({ data: { name: " 홍길동 " }, error: null }),
    });
    const res = await callRoute(route, { headers });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: "홍길동" });
    const query = recorder.queries.find((q) => q.table === "profiles");
    expect(query && argsOf(query, "select")).toEqual(["name"]);
    expect(query && argsOf(query, "eq")).toEqual(["id", USER]);
  });

  test("행이 없거나 이름이 비면 null 이다", async () => {
    fake({ profiles: () => ({ data: { name: "  " }, error: null }) });
    expect((await callRoute(route, { headers })).body).toEqual({ name: null });
    fake({ profiles: () => ({ data: null, error: null }) });
    expect((await callRoute(route, { headers })).body).toEqual({ name: null });
  });

  test("DB 오류는 500 이다", async () => {
    fake({ profiles: () => ({ data: null, error: new Error("db") }) });
    expect((await callRoute(route, { headers })).status).toBe(500);
  });

  test("HEAD 는 GET 과 같이 읽기만 한다(부수 효과 없음), POST 는 405", async () => {
    fake({ profiles: () => ({ data: { name: "a" }, error: null }) });
    const res = await callRoute(route, { method: "POST", headers, body: {} });
    expect(res.status).toBe(405);
  });
});

describe("PUT /api/student-profile", () => {
  const route = { app, path: "/api/student-profile" };

  test("토큰이 없으면 401 이고 쓰지 않는다", async () => {
    const recorder = fake({});
    const res = await callRoute(route, {
      method: "PUT",
      headers: { authorization: "" },
      body: { grade: "고2", semester: 1 },
    });
    expect(res.status).toBe(401);
    expect(recorder.queries).toEqual([]);
  });

  test("보낸 칸만 본인 행에 upsert 하고 updated_by 를 본인으로 채운다(204)", async () => {
    const recorder = fake({
      student_profiles: () => ({ data: null, error: null }),
    });
    const res = await callRoute(route, {
      method: "PUT",
      headers,
      body: { grade: "고2", semester: 1, career: "의사" },
    });
    expect(res.status).toBe(204);
    const query = recorder.queries.find((q) => q.table === "student_profiles");
    expect(query && argsOf(query, "upsert")).toEqual([
      {
        profile_id: USER,
        grade: "고2",
        semester: 1,
        career: "의사",
        updated_by: USER,
      },
      { onConflict: "profile_id" },
    ]);
  });

  test("진로, 학과, 희망 대학은 80자까지 받고 81자면 400 이고 쓰지 않는다", async () => {
    const long = "가".repeat(81);
    for (const extra of [
      { career: long },
      { department: long },
      { universities: [long] },
    ]) {
      const recorder = fake({
        student_profiles: () => ({ data: null, error: null }),
      });
      const res = await callRoute(route, {
        method: "PUT",
        headers,
        body: { grade: "고2", semester: 1, ...extra },
      });
      expect(res.status).toBe(400);
      expect(recorder.queries).toEqual([]);
    }

    fake({ student_profiles: () => ({ data: null, error: null }) });
    const ok = await callRoute(route, {
      method: "PUT",
      headers,
      body: {
        grade: "고2",
        semester: 1,
        career: "가".repeat(80),
        department: "가".repeat(80),
        universities: ["가".repeat(80)],
      },
    });
    expect(ok.status).toBe(204);
  });

  test("성장설계 시작 화면의 칸 전부를 받는다", async () => {
    const recorder = fake({
      student_profiles: () => ({ data: null, error: null }),
    });
    const body = {
      school_type: "일반고",
      admission_year: 2025,
      grade: "고2",
      semester: 2,
      career: null,
      department: null,
      universities: ["서울대"],
    };
    const res = await callRoute(route, { method: "PUT", headers, body });
    expect(res.status).toBe(204);
    const query = recorder.queries.find((q) => q.table === "student_profiles");
    expect(query && argsOf(query, "upsert")?.[0]).toEqual({
      profile_id: USER,
      ...body,
      updated_by: USER,
    });
  });

  test("profile_id 같은 다른 칸은 400 이다(남의 행을 고를 수 없다)", async () => {
    const recorder = fake({});
    const res = await callRoute(route, {
      method: "PUT",
      headers,
      body: { grade: "고2", semester: 1, profile_id: "other" },
    });
    expect(res.status).toBe(400);
    expect(recorder.queries).toEqual([]);
  });

  test("DB 가 받지 않는 학년, 학기, 대학 수는 400 이다", async () => {
    fake({});
    for (const body of [
      { grade: "고4", semester: 1 },
      { grade: "고2", semester: 3 },
      { grade: "고2", semester: 1, universities: ["a", "b", "c"] },
    ]) {
      expect(
        (await callRoute(route, { method: "PUT", headers, body })).status,
      ).toBe(400);
    }
  });

  test("DB 오류는 500 이다", async () => {
    fake({
      student_profiles: () => ({ data: null, error: new Error("db") }),
    });
    const res = await callRoute(route, {
      method: "PUT",
      headers,
      body: { grade: "고2", semester: 1 },
    });
    expect(res.status).toBe(500);
  });
});

describe("POST /api/student-profile/promote", () => {
  const route = { app, path: "/api/student-profile/promote" };

  test("본인 행의 학년과 학기만 바꾸고 204 다", async () => {
    const recorder = fake({
      student_profiles: () => ({ data: [{ profile_id: USER }], error: null }),
    });
    const res = await callRoute(route, {
      method: "POST",
      headers,
      body: { grade: 3, semester: 1 },
    });
    expect(res.status).toBe(204);
    const query = recorder.queries.find((q) => q.table === "student_profiles");
    expect(query && argsOf(query, "update")).toEqual([
      { grade: "고3", semester: 1, updated_by: USER },
    ]);
    expect(query && argsOf(query, "eq")).toEqual(["profile_id", USER]);
  });

  test("본인 행이 없으면 404 STUDENT_PROFILE_NOT_FOUND 다", async () => {
    fake({ student_profiles: () => ({ data: [], error: null }) });
    const res = await callRoute(route, {
      method: "POST",
      headers,
      body: { grade: 2, semester: 1 },
    });
    expect(res.status).toBe(404);
    expect((res.body as { code: string }).code).toBe(
      "STUDENT_PROFILE_NOT_FOUND",
    );
  });

  test("고2, 고3 1학기 말고는 400 이다", async () => {
    fake({});
    for (const body of [
      { grade: 1, semester: 1 },
      { grade: 3, semester: 2 },
    ]) {
      expect(
        (await callRoute(route, { method: "POST", headers, body })).status,
      ).toBe(400);
    }
  });

  test("DB 오류는 500 이다", async () => {
    fake({ student_profiles: () => ({ data: null, error: new Error("db") }) });
    const res = await callRoute(route, {
      method: "POST",
      headers,
      body: { grade: 2, semester: 1 },
    });
    expect(res.status).toBe(500);
  });
});
