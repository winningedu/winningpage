// POST /api/diagnosis/submit: server-side scoring (judge-report 3-2).
// The engine is mocked here, it is built in parallel under packages/core/diagnosis-v3/.

import {
  CALC_EXAMPLE,
  validAnswers,
} from "@winning/core/diagnosis-v3/testFixtures.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({ db: null as unknown }));
const engine = vi.hoisted(() => ({ score: vi.fn() }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => state.db,
}));

vi.mock("@winning/core/diagnosis-v3/index.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  scoreDiagnosisV3: engine.score,
}));

import { createRootApp } from "#api/_lib/hono/root.js";
import { diagnosisSubmit } from "#api/_routes/diagnosis/submit.js";

const ATTEMPT = "98af95da-47bf-4cee-8a2e-7d70d07fb1c9";

type Setup = {
  attempt?: Row | null;
  report?: Row | null;
  /** row another request stored between our replay check and our insert */
  winner?: Row;
  profile?: Row | null;
  admission?: Row[];
  admissionError?: unknown;
  reportError?: unknown;
  profileError?: unknown;
  /** holds the first diagnosis_reports read until released */
  holdReport?: boolean;
};

// Fake query builder: eq/is record filters, awaiting resolves the table rows.
function setup(init: Setup = {}) {
  const attempt =
    init.attempt === undefined
      ? { profile_id: "me", kind: "free" }
      : init.attempt;
  const log = {
    upserts: [] as { row: Row; opts: unknown }[],
    admissionFilters: [] as [string, string, unknown][],
    tables: [] as string[],
    release: null as (() => void) | null,
  };
  let report = init.report ?? null;
  state.db = {
    from: (table: string) => {
      log.tables.push(table);
      const query = {
        select: () => query,
        eq: (col: string, value: unknown) => {
          if (table === "admission_results")
            log.admissionFilters.push(["eq", col, value]);
          return query;
        },
        is: (col: string, value: unknown) => {
          log.admissionFilters.push(["is", col, value]);
          return query;
        },
        maybeSingle: async () => {
          if (table === "diagnosis_attempts")
            return { data: attempt, error: null };
          if (table === "diagnosis_reports") {
            if (init.holdReport && log.release === null) {
              await new Promise<void>((resolve) => {
                log.release = resolve;
              });
            }
            return { data: report, error: init.reportError ?? null };
          }
          if (table === "profiles")
            return {
              data: init.profile ?? null,
              error: init.profileError ?? null,
            };
          return { data: null, error: null };
        },
        upsert: async (row: Row, opts: unknown) => {
          log.upserts.push({ row, opts });
          report ??= init.winner ?? {
            schema_version: row.schema_version,
            payload: row.payload,
          };
          return { error: null };
        },
        // biome-ignore lint/suspicious/noThenProperty: the real query builder is awaitable
        then: (resolve: (v: unknown) => unknown) =>
          resolve({
            data: init.admission ?? [],
            error: init.admissionError ?? null,
          }),
      };
      return query;
    },
    auth: {
      getUser: async () => ({ data: { user: { id: "me" } }, error: null }),
    },
  };
  return log;
}

const app = createRootApp().route("/api/diagnosis/submit", diagnosisSubmit);

const request = async (
  body: unknown,
  headers: Record<string, string> = { authorization: "Bearer t" },
  method = "POST",
) => {
  const res = await app.request("/api/diagnosis/submit", {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json(), res };
};

const post = (body: unknown) => request(body);

beforeEach(() => {
  engine.score.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("diagnosis/submit ownership and body", () => {
  test("attemptId that is not a uuid is 400 INVALID_BODY", async () => {
    setup();
    const res = await post({ attemptId: "nope", answers: {} });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "INVALID_BODY" });
  });

  test("answers that is not an object is 400 INVALID_BODY", async () => {
    setup();
    const res = await post({ attemptId: ATTEMPT, answers: [1] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "INVALID_BODY" });
  });

  test("oversized answers is 413 PAYLOAD_TOO_LARGE", async () => {
    setup();
    const res = await post({
      attemptId: ATTEMPT,
      answers: { big: "x".repeat(600 * 1024) },
    });
    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });

  test("missing attempt is 404 ATTEMPT_NOT_FOUND", async () => {
    setup({ attempt: null });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: "ATTEMPT_NOT_FOUND" });
  });

  test("attempt owned by someone else is 403 FORBIDDEN", async () => {
    setup({ attempt: { profile_id: "other", kind: "free" } });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "FORBIDDEN" });
  });

  test("schoolmentor rejects an attempt that is not kind tenant", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    setup({ attempt: { profile_id: "me", kind: "free" } });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "ATTEMPT_NOT_COUNTED" });
  });
});

describe("diagnosis/submit 프리미엄", () => {
  test("지정 전에 개인 이용권으로 시작한 진단은 지정 뒤에도 저장한다", async () => {
    vi.stubEnv("SITE", "winning");
    const log = setup({
      attempt: { profile_id: "me", kind: "credit" },
      report: { schema_version: "2026-11-v3", payload: {} },
    });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(200);
    expect(log.tables).toContain("diagnosis_attempts");
  });
});

describe("diagnosis/submit 인증과 메서드", () => {
  test("토큰이 없으면 401 problem", async () => {
    setup();
    const res = await request({ attemptId: ATTEMPT, answers: {} }, {});
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  test("POST 가 아니면 405 와 Allow", async () => {
    setup();
    const res = await request(undefined, { authorization: "Bearer t" }, "GET");
    expect(res.status).toBe(405);
    expect(res.res.headers.get("allow")).toBe("POST");
  });

  test("응답은 no-store 다", async () => {
    setup({ report: { schema_version: "2026-11-v3", payload: {} } });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("diagnosis/submit 읽기 순서", () => {
  test("저장된 리포트 확인과 프로필 읽기를 함께 시작한다", async () => {
    const log = setup({
      holdReport: true,
      report: { schema_version: "2026-11-v3", payload: { stored: 1 } },
    });
    const pending = post({ attemptId: ATTEMPT, answers: {} });
    await vi.waitFor(() => {
      expect(log.release).not.toBeNull();
      expect(log.tables).toContain("profiles");
    });
    log.release?.();
    expect((await pending).status).toBe(200);
  });

  test("두 읽기가 모두 실패하면 저장된 리포트 오류가 응답을 정한다", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    setup({
      reportError: { message: "report boom" },
      profileError: { message: "profile boom" },
    });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(500);
    expect(spy.mock.calls.map((call) => call[0])).toEqual([
      "diagnosis/submit 기존 리포트 조회 실패:",
    ]);
  });

  test("저장된 리포트가 있으면 프로필 오류는 응답에 영향이 없다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setup({
      report: { schema_version: "2026-11-v3", payload: { stored: 1 } },
      profileError: { message: "profile boom" },
    });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(200);
  });
});

describe("diagnosis/submit replay and validation", () => {
  test("an existing report is returned unchanged without calling the engine", async () => {
    setup({ report: { schema_version: "2026-11-v3", payload: { stored: 1 } } });
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      schemaVersion: "2026-11-v3",
      payload: { stored: 1 },
    });
    expect(engine.score).not.toHaveBeenCalled();
  });

  test("answers that fail validateAnswers are 400 INVALID_ANSWERS with errors", async () => {
    setup();
    const res = await post({ attemptId: ATTEMPT, answers: {} });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: "INVALID_ANSWERS",
      errors: expect.arrayContaining([{ path: "q1", message: "missing" }]),
    });
    expect(engine.score).not.toHaveBeenCalled();
  });
});

describe("diagnosis/submit scoring", () => {
  const payload = { engine: "payload" };
  beforeEach(() => {
    vi.useFakeTimers();
    // 2026-11-09 01:00 in Seoul is still 2026-11-08 in UTC: the date follows the member zone.
    vi.setSystemTime(new Date("2026-11-08T16:00:00Z"));
    engine.score.mockReturnValue(payload);
  });
  afterEach(() => vi.useRealTimers());

  const cutRow = (over: Row) => ({
    result_year: 2025,
    university_name: "U",
    department_name: "D",
    admission_track: "T",
    grade_50: 1.5,
    grade_70: 1.9,
    competition_rate: 7.5,
    variant_seq: 0,
    ...over,
  });

  test("scores with the member-zone date, profile inputs and the fetched cut", async () => {
    const log = setup({
      profile: {
        name: " 홍길동 ",
        created_at: "2026-10-31T16:30:00Z",
        time_zone: "Asia/Seoul",
      },
      admission: [
        cutRow({ result_year: 2024, grade_50: 9 }),
        cutRow({ result_year: 2025, variant_seq: 1, grade_50: 8 }),
        cutRow({ result_year: 2025 }),
        cutRow({ result_year: 2026, grade_50: null, grade_70: null }),
      ],
    });
    const res = await post({ attemptId: ATTEMPT, answers: CALC_EXAMPLE });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ schemaVersion: "2026-11-v3", payload });
    expect(engine.score).toHaveBeenCalledWith(CALC_EXAMPLE, {
      diagnosedAt: "2026-11-09",
      joinedAt: "2026-11-01",
      studentName: "홍길동",
      admission: {
        cut50: 1.5,
        cut70: 1.9,
        competitionRate: 7.5,
        universityName: "U",
        unitName: "D",
        typeName: "T",
        year: 2025,
      },
      excludedServices: [],
    });
    expect(log.admissionFilters).toContainEqual([
      "is",
      "subject_reflection",
      null,
    ]);
    expect(log.upserts).toHaveLength(1);
    expect(log.upserts[0]?.opts).toMatchObject({
      onConflict: "attempt_id",
      ignoreDuplicates: true,
    });
    expect(log.upserts[0]?.row).toEqual({
      attempt_id: ATTEMPT,
      profile_id: "me",
      schema_version: "2026-11-v3",
      diagnosed_at: "2026-11-09",
      snapshot: {
        answers: CALC_EXAMPLE,
        context: engine.score.mock.calls[0]?.[1],
      },
      payload,
    });
  });

  test("schoolmentor excludes CALL from the engine context (site callmentor feature off)", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    setup({ attempt: { profile_id: "me", kind: "tenant" } });
    const res = await post({ attemptId: ATTEMPT, answers: CALC_EXAMPLE });
    expect(res.status).toBe(200);
    expect(engine.score.mock.calls[0]?.[1]).toMatchObject({
      excludedServices: ["CALL"],
    });
  });

  test("diagnosedAt is the member's local day in profiles.time_zone", async () => {
    vi.setSystemTime(new Date("2026-05-31T15:30:00Z"));
    const answers = {
      ...validAnswers("M3"),
      q13: [{ kind: "PERF", date: "2026-06-20" }],
    };
    setup({ profile: { name: "A", time_zone: "Asia/Seoul" } });
    await post({ attemptId: ATTEMPT, answers });
    expect(engine.score.mock.calls[0]?.[1]).toMatchObject({
      diagnosedAt: "2026-06-01",
    });

    engine.score.mockClear();
    setup({ profile: { name: "A", time_zone: "America/Los_Angeles" } });
    await post({ attemptId: ATTEMPT, answers });
    expect(engine.score.mock.calls[0]?.[1]).toMatchObject({
      diagnosedAt: "2026-05-31",
    });
  });

  test("joinedAt is the day of created_at in the member zone", async () => {
    setup({
      profile: {
        name: "A",
        time_zone: "America/Los_Angeles",
        created_at: "2026-11-01T03:00:00Z",
      },
    });
    await post({ attemptId: ATTEMPT, answers: validAnswers("M3") });
    expect(engine.score.mock.calls[0]?.[1]).toMatchObject({
      joinedAt: "2026-10-31",
    });
  });

  test("M3 q6 sent by the client is replaced by the mean of the six scores", async () => {
    const log = setup();
    const answers = { ...validAnswers("M3"), q6: 1 };
    const res = await post({ attemptId: ATTEMPT, answers });
    expect(res.status).toBe(200);
    expect(engine.score.mock.calls[0]?.[0]).toMatchObject({ q6: 80 });
    expect(log.upserts[0]?.row).toMatchObject({
      snapshot: { answers: { q6: 80 } },
    });
  });

  test("a track without q15 skips the admission query", async () => {
    setup();
    const res = await post({ attemptId: ATTEMPT, answers: validAnswers("M3") });
    expect(res.status).toBe(200);
    expect(engine.score.mock.calls[0]?.[1]).toMatchObject({
      admission: null,
      joinedAt: null,
      studentName: null,
    });
  });

  test("no row with a cut gives admission null", async () => {
    setup({ admission: [cutRow({ grade_50: null, grade_70: null })] });
    await post({ attemptId: ATTEMPT, answers: CALC_EXAMPLE });
    expect(engine.score.mock.calls[0]?.[1]).toMatchObject({ admission: null });
  });

  test("a failed cut query is 500 and nothing is stored", async () => {
    const log = setup({ admissionError: { message: "boom" } });
    const res = await post({ attemptId: ATTEMPT, answers: CALC_EXAMPLE });
    expect(res.status).toBe(500);
    expect(log.upserts).toHaveLength(0);
  });

  test("the response is the stored row, so a racing submit returns the winner", async () => {
    setup({
      winner: { schema_version: "2026-11-v3", payload: { winner: 1 } },
    });
    const res = await post({ attemptId: ATTEMPT, answers: CALC_EXAMPLE });
    expect(res.body).toMatchObject({ payload: { winner: 1 } });
  });
});
