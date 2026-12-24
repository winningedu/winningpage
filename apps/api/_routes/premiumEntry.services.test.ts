// 진입 중에 만든 것의 주인은 학생이다. 헤더가 없는 요청은 지금과 같다.

import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { callsOf, queriesOn } from "#api/_lib/adminRoute.testkit.js";
import {
  CONSULTANT,
  enter,
  entryDb,
  SESSION,
  STUDENT,
} from "#api/_lib/hono/entry.testkit.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { createRootApp } from "#api/_lib/hono/root.js";
import { user } from "#api/_lib/hono/user.js";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));
vi.mock("#api/_lib/ai/gemini.js", async (original) => ({
  ...(await original<object>()),
  generateWithRetry: async () => {
    const keys = [
      "title",
      "selection_basis",
      "core_content",
      "previous_link",
      "cross_subject",
      "score_strength",
      "deepening",
    ];
    const topic = Object.fromEntries(keys.map((key) => [key, "내용"]));
    return {
      text: JSON.stringify({ topics: [topic, topic, topic] }),
      candidates: [{ finishReason: "STOP" }],
    };
  },
}));
vi.mock("#api/_lib/performance/knowledge.js", async (original) => ({
  ...(await original<object>()),
  loadDynamicAssessmentKnowledge: async () => ({ text: "" }),
  loadRelevantStudentSessions: async () => [],
  formatRelevantStudentSessionsForPrompt: () => "",
}));

import { app } from "#api/_routes/app.js";

beforeEach(() => {
  vi.stubEnv("SITE", "winning");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** insert 한 테이블에만 그 행을 돌려주고 나머지 읽기는 비어 있다. */
const empty = (query: { calls: { method: string }[] }) => ({
  data: query.calls.some((call) => call.method === "maybeSingle") ? null : [],
  error: null,
});

const inserted = (db: ReturnType<typeof entryDb>, table: string) =>
  queriesOn(db, table).flatMap((query) =>
    callsOf(query, "insert").map((call) => call.args[0]),
  );

describe("진입 중에 만든 행의 주인", () => {
  test.each([
    [
      "수행평가",
      "/api/performance/session",
      "performance_sessions",
      {
        action: "create",
        basicInfo: {
          gradeLabel: "고1",
          semester: "1학기",
          subjectGroup: "과학",
          subject: "물리",
          careerGoal: "연구원",
        },
      },
    ],
    [
      "심화탐구",
      "/api/inquiry/session",
      "inquiry_sessions",
      {
        action: "create",
        info: {
          gradeLabel: "고2",
          semester: 1,
          career: "교사",
          area: "subject",
          subject: "수학",
          activityName: null,
        },
      },
    ],
    [
      "자기평가",
      "/api/selfeval/session",
      "selfeval_sessions",
      {
        action: "create",
        academicYear: 2026,
        gradeLabel: "고2",
        semester: 1,
        area: "subject",
        subject: "생명과학",
        targetChars: 500,
        targetCharsMode: "with_space",
        career: { career: null, department: null, universities: [] },
        growthApplied: false,
      },
    ],
  ])("%s", async (service, path, table, body) => {
    // 어느 테이블을 읽어도 빈 결과다. 만드는 행만 본다.
    const db = entryDb(service, new Proxy({}, { get: () => empty }));
    state.db = db;

    await enter(app, path, { method: "POST", body });

    expect(inserted(db, table)).toEqual([
      expect.objectContaining({ profile_id: STUDENT }),
    ]);
    expect(JSON.stringify([db.queries, db.rpcCalls.slice(1)])).not.toContain(
      CONSULTANT,
    );
  });

  test("첨부는 학생 폴더의 서명 주소를 받는다", async () => {
    const paths: string[] = [];
    const db = entryDb("수행평가", {
      performance_sessions: () => ({ data: { id: SESSION }, error: null }),
      performance_attachments: (query) => ({
        data: query.calls.some((call) => call.method === "single")
          ? { id: "attachment-1" }
          : [],
        error: null,
      }),
    });
    state.db = {
      ...db,
      storage: {
        from: () => ({
          createSignedUploadUrl: async (path: string) => {
            paths.push(path);
            return { data: { path, token: "t", signedUrl: "u" }, error: null };
          },
        }),
      },
    };

    await enter(app, "/api/performance/upload-url", {
      method: "POST",
      body: { sessionId: SESSION, mimeType: "image/png", byteSize: 100 },
    });

    expect(paths).toEqual([
      expect.stringMatching(new RegExp(`^${STUDENT}/${SESSION}/.+\\.png$`)),
    ]);
  });
});

test("이용 횟수는 학생에게서 빠지고 컨설턴트는 그대로다", async () => {
  const sessionRow = {
    id: SESSION,
    profile_id: STUDENT,
    grade_label: "고1",
    semester: "1학기",
    subject_group: "과학",
    subject: "물리",
    career_goal: "연구원",
    guide_input_mode: "manual",
    guide_freetext: "안내문 내용",
    guide_json: null,
  };
  const db = entryDb(
    "수행평가",
    {
      performance_sessions: (query) => ({
        data: query.calls.some((call) => call.method === "maybeSingle")
          ? sessionRow
          : [sessionRow],
        error: null,
      }),
    },
    {
      fn_premium_in_period: () => ({ data: false, error: null }),
      consume_performance_credit: () => ({
        data: { status: "already_charged" },
        error: null,
      }),
    },
  );
  state.db = db;

  await enter(app, "/api/performance/recommend-topics", {
    method: "POST",
    body: { sessionId: SESSION },
  });

  const consumed = db.rpcCalls.filter((call) => /consume/.test(call.name));
  expect(consumed).toEqual([
    {
      name: "consume_performance_credit",
      args: expect.objectContaining({ p_profile_id: STUDENT }),
    },
  ]);
});

describe("사용자 바꾸기", () => {
  test("user 와 userId 는 함께 학생이고 token 은 컨설턴트의 것이다", async () => {
    state.db = entryDb("수행평가");
    const probe = createRootApp().get(
      "/api/performance/reports",
      user({ unhandledMessage: "m", logLabel: "l" }),
      (c) =>
        c.json({ user: c.var.user, userId: c.var.userId, token: c.var.token }),
    );

    const res = await enter(probe, "/api/performance/reports");

    expect(res.body).toEqual({
      user: { id: STUDENT },
      userId: STUDENT,
      token: "consultant-token",
    });
  });

  test("학생 계정을 읽지 못하면 500 으로 거절한다", async () => {
    const db = entryDb("수행평가");
    db.auth.admin.getUserById = async () => ({
      data: { user: null as never },
      error: null,
    });
    state.db = db;

    const res = await enter(app, "/api/performance/reports");

    expect(res.status).toBe(500);
    expect(db.queries).toEqual([]);
  });

  test("헤더가 없는 요청은 진입을 확인하지 않고 본인으로 처리한다", async () => {
    const db = entryDb("수행평가", { performance_sessions: empty });
    const getUser = vi.spyOn(db.auth, "getUser");
    const getUserById = vi.spyOn(db.auth.admin, "getUserById");
    state.db = db;

    const res = await app.request("/api/performance/reports", {
      headers: { authorization: "Bearer consultant-token" },
    });

    expect(res.status).toBe(200);
    expect(db.rpcCalls.map((call) => call.name)).not.toContain(
      "fn_premium_entry_student",
    );
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(getUserById).not.toHaveBeenCalled();
    expect(JSON.stringify(db.queries)).toContain(CONSULTANT);
  });

  // 진입 중 만든 학생 판정이 다음 요청으로 새지 않아야 한다.
  test("진입 요청 바로 뒤의 본인 요청은 본인이다", async () => {
    const db = entryDb("수행평가", { performance_sessions: empty });
    state.db = db;
    await enter(app, "/api/performance/reports");
    db.queries.length = 0;

    await app.request("/api/performance/reports", {
      headers: { authorization: "Bearer consultant-token" },
    });

    expect(JSON.stringify(db.queries)).not.toContain(STUDENT);
  });

  test("같은 Idempotency-Key 라도 학생 요청과 컨설턴트 요청의 응답은 섞이지 않는다", async () => {
    const stored = new Map<string, unknown>();
    const keyOf = (args: Record<string, unknown>) =>
      JSON.stringify([args.p_user, args.p_route, args.p_key]);
    state.db = entryDb(
      "수행평가",
      {},
      {
        fn_idempotency_claim: (args) => {
          const body = stored.get(keyOf(args));
          return {
            data: body
              ? { state: "done", status: 200, body }
              : { state: "claimed" },
            error: null,
          };
        },
        fn_idempotency_complete: (args) => {
          stored.set(keyOf(args), args.p_body);
          return { data: null, error: null };
        },
      },
    );
    const probe = createRootApp().post(
      "/api/performance/finalize",
      user({ unhandledMessage: "m", logLabel: "l" }),
      idempotency(),
      (c) => c.json({ owner: c.var.userId }),
    );
    const send = async (headers: Record<string, string>) => {
      const res = await probe.request("/api/performance/finalize", {
        method: "POST",
        headers: {
          authorization: "Bearer consultant-token",
          "idempotency-key": "same-key",
          ...headers,
        },
      });
      return res.json();
    };

    const asStudent = await send({ [PREMIUM_ENTRY_HEADER]: SESSION });
    const asSelf = await send({});
    const studentAgain = await send({ [PREMIUM_ENTRY_HEADER]: SESSION });

    expect([asStudent, asSelf, studentAgain]).toEqual([
      { owner: STUDENT },
      { owner: CONSULTANT },
      { owner: STUDENT },
    ]);
    expect(stored.size).toBe(2);
  });
});
