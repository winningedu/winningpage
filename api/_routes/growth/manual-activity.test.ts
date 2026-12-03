// POST, DELETE /api/growth/manual-activity: Hono 라우트를 루트 앱으로 부른다.
// 브라우저가 RLS 로 하던 일(본인 manual 행만 넣고 지운다)을 서비스 롤 라우트가 같은 범위로 하는지 본다.

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  manualActivityDeleteResponse,
  manualActivityResponse,
} from "../../../shared/growth/manual-activity.js";
import {
  argsOf,
  callRoute,
  callsOf,
  createRecorder,
  firstQuery,
  problemCode,
  type Respond,
} from "../../_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ supabase: null as unknown }));

vi.mock("../../_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.supabase,
}));

import { app } from "../app.js";

const route = { app, path: "/api/growth/manual-activity" };
const ME = "11111111-1111-4111-8111-111111111111";
const ROW = "33333333-3333-4333-8333-333333333333";

function setup(activity_records: Respond) {
  const recorder = createRecorder({ activity_records });
  kit.supabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: ME } }, error: null }),
    },
    from: recorder.from,
    rpc: recorder.rpc,
  };
  return recorder;
}

/** activity_records 에 건 insert 쿼리. 그 앞에 개수 조회가 있다. */
function insertQuery(recorder: ReturnType<typeof setup>) {
  const query = recorder.queries.find(
    (q) => q.table === "activity_records" && callsOf(q, "insert").length > 0,
  );
  if (!query) throw new Error("insert 쿼리가 없습니다.");
  return query;
}

const inserted: Respond = () => ({ data: { id: ROW }, error: null });

const body = {
  gradeLabel: "고1",
  semester: 2,
  subjectGroup: "통합사회",
  topic: "도시 열섬 현상",
  concept: null,
  method: null,
  result: null,
  limitation: null,
};

beforeEach(() => {
  kit.supabase = null;
});

describe("POST /api/growth/manual-activity 학생당 개수 한도", () => {
  // count 를 센 쿼리와 insert, delete 를 구분해 답한다. counts 는 센 순서대로 돌려줄 개수다.
  function capped(counts: number[]): Respond {
    let seen = 0;
    return (query) => {
      if (callsOf(query, "insert").length > 0) return inserted(query);
      if (callsOf(query, "delete").length > 0)
        return { data: null, error: null };
      return { data: null, error: null, count: counts[seen++] ?? 0 };
    };
  }

  test("본인 직접 입력 행이 이미 120개면 409 MANUAL_ACTIVITY_LIMIT 이고 넣지 않는다", async () => {
    const recorder = setup(capped([120]));
    const res = await callRoute(route, { method: "POST", body });
    expect(res.status).toBe(409);
    expect(problemCode(res.body)).toBe("MANUAL_ACTIVITY_LIMIT");
    const queries = recorder.queries.filter(
      (q) => q.table === "activity_records",
    );
    expect(queries.some((q) => callsOf(q, "insert").length > 0)).toBe(false);
    const [count] = queries;
    expect(count && callsOf(count, "eq").map((c) => c.args)).toEqual([
      ["profile_id", ME],
      ["source_program", "manual"],
    ]);
  });

  test("동시 요청으로 넣은 뒤 120개를 넘으면 방금 넣은 행을 지우고 409 다", async () => {
    const recorder = setup(capped([119, 121]));
    const res = await callRoute(route, { method: "POST", body });
    expect(res.status).toBe(409);
    expect(problemCode(res.body)).toBe("MANUAL_ACTIVITY_LIMIT");
    const removed = recorder.queries.find(
      (q) => q.table === "activity_records" && callsOf(q, "delete").length > 0,
    );
    expect(removed && callsOf(removed, "eq").map((c) => c.args)).toEqual([
      ["id", ROW],
      ["profile_id", ME],
      ["source_program", "manual"],
    ]);
  });

  test("넣은 뒤 120개 이하면 그대로 200 이다", async () => {
    setup(capped([119, 120]));
    const capRes = await callRoute(route, { method: "POST", body });
    expect(capRes.status).toBe(200);
  });
});

describe("POST /api/growth/manual-activity", () => {
  test("토큰 사용자의 manual draft 행으로 넣고 id 를 돌려준다", async () => {
    const recorder = setup(inserted);
    const res = await callRoute(route, {
      method: "POST",
      // 본문의 profileId 는 무시한다.
      body: { ...body, profileId: "99999999-9999-4999-8999-999999999999" },
    });
    expect(res.status).toBe(200);
    expect(manualActivityResponse.parse(res.body)).toEqual({ id: ROW });
    const query = insertQuery(recorder);
    expect(argsOf(query, "insert")).toEqual([
      {
        profile_id: ME,
        source_program: "manual",
        status: "draft",
        grade_label: "고1",
        semester: 2,
        subject_group: "교과",
        subject: "통합사회",
        topic: "도시 열섬 현상",
        concept: null,
        method: null,
        result: null,
        limitation: null,
      },
    ]);
  });

  test("동아리처럼 영역으로 적으면 영역 값으로 넣고 subject 는 null 이다", async () => {
    const recorder = setup(inserted);
    await callRoute(route, {
      method: "POST",
      body: { ...body, subjectGroup: "동아리 활동" },
    });
    expect(argsOf(insertQuery(recorder), "insert")).toEqual([
      expect.objectContaining({ subject_group: "동아리", subject: null }),
    ]);
  });

  test("앞뒤 공백은 자르고 서술 칸은 그대로 넣는다", async () => {
    const recorder = setup(inserted);
    await callRoute(route, {
      method: "POST",
      body: { ...body, topic: "  열섬  ", concept: "원인" },
    });
    expect(argsOf(insertQuery(recorder), "insert")).toEqual([
      expect.objectContaining({ topic: "열섬", concept: "원인" }),
    ]);
  });

  test.each([
    ["학년이 범위 밖", { gradeLabel: "고4" }],
    ["학기가 범위 밖", { semester: 3 }],
    ["주제가 공백", { topic: "   " }],
    ["과목 또는 영역이 비어 있음", { subjectGroup: "" }],
    ["주제가 100자 초과", { topic: "가".repeat(101) }],
    ["서술이 1000자 초과", { result: "가".repeat(1001) }],
  ])("%s 이면 400 이고 DB 에 쓰지 않는다", async (_name, over) => {
    const recorder = setup(inserted);
    const res = await callRoute(route, {
      method: "POST",
      body: { ...body, ...over },
    });
    expect(res.status).toBe(400);
    expect(problemCode(res.body)).toBe("VALIDATION_FAILED");
    expect(recorder.queries).toEqual([]);
  });

  test("DB 가 거절하면 500 이다", async () => {
    setup(() => ({ data: null, error: { message: "check violation" } }));
    const res = await callRoute(route, { method: "POST", body });
    expect(res.status).toBe(500);
  });

  test("Authorization 이 없으면 401 이다", async () => {
    setup(inserted);
    const res = await callRoute(route, {
      method: "POST",
      body,
      headers: { authorization: "" },
    });
    expect(res.status).toBe(401);
  });
});

describe("DELETE /api/growth/manual-activity", () => {
  test("id, 본인 profile_id, manual 세 조건으로만 지운다", async () => {
    const recorder = setup(() => ({ data: null, error: null }));
    const res = await callRoute(route, { method: "DELETE", body: { id: ROW } });
    expect(res.status).toBe(200);
    expect(manualActivityDeleteResponse.parse(res.body)).toEqual({});
    const query = firstQuery(recorder, "activity_records");
    expect(callsOf(query, "delete")).toHaveLength(1);
    expect(callsOf(query, "eq").map((call) => call.args)).toEqual([
      ["id", ROW],
      ["profile_id", ME],
      ["source_program", "manual"],
    ]);
  });

  test("id 가 uuid 가 아니면 400 이다", async () => {
    const recorder = setup(() => ({ data: null, error: null }));
    const res = await callRoute(route, { method: "DELETE", body: { id: "x" } });
    expect(res.status).toBe(400);
    expect(recorder.queries).toEqual([]);
  });

  test("DB 오류는 500 이다", async () => {
    setup(() => ({ data: null, error: { message: "boom" } }));
    const res = await callRoute(route, { method: "DELETE", body: { id: ROW } });
    expect(res.status).toBe(500);
  });
});

test("POST, DELETE 가 아니면 405 와 Allow 를 준다", async () => {
  setup(inserted);
  const res = await callRoute(route, { method: "PATCH" });
  expect(res.status).toBe(405);
  expect(res.headers.allow).toBe("DELETE, POST");
});
