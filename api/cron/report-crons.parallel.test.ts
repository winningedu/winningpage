// 일간, 주간, 월간 리포트 크론: 기간별로 묶인 조회는 함께 시작하고, 결과는 원래 기간 순서로 쓴다(발송 순서와 오류 우선순위가 같다).

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

interface Deferred {
  promise: Promise<Map<string, unknown>>;
  resolve: (value: Map<string, unknown>) => void;
}

function deferred(): Deferred {
  let resolve: (value: Map<string, unknown>) => void = () => {};
  const promise = new Promise<Map<string, unknown>>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const state = vi.hoisted(() => ({
  started: [] as string[],
  sent: [] as string[],
  gates: {} as Record<string, Deferred>,
}));

vi.mock("#api/_lib/supabaseAdmin.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/supabaseAdmin.js")>()),
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => ({}),
}));

vi.mock("#api/_lib/goal/reportNotify.js", () => ({
  findDueStudents: async () =>
    new Map([
      ["A", ["a1"]],
      ["B", ["b1"]],
    ]),
}));

vi.mock("#api/_lib/goal/reportSend.js", () => {
  const load = async (_db: unknown, _ids: unknown, key: string) => {
    state.started.push(key);
    const gate = state.gates[key];
    if (!gate) throw new Error("gate missing");
    return gate.promise;
  };
  const send = async (_db: unknown, input: { studentProfileId: string }) => {
    state.sent.push(input.studentProfileId);
    return { noParent: false, outcomes: [{ status: "sent" }] };
  };
  return {
    loadDailyReportInputs: load,
    loadWeeklyReportInputs: load,
    loadMonthlyReportInputs: load,
    sendDailyReport: send,
    sendWeeklyReport: send,
    sendMonthlyReport: send,
  };
});

import dailyApp from "#api/cron/daily-report.js";
import monthlyApp from "#api/cron/monthly-report.js";
import weeklyApp from "#api/cron/weekly-report.js";

const CASES = [
  ["daily", "/api/cron/daily-report", dailyApp],
  ["weekly", "/api/cron/weekly-report", weeklyApp],
  ["monthly", "/api/cron/monthly-report", monthlyApp],
] as const;

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "cron-secret");
  state.started = [];
  state.sent = [];
  state.gates = { A: deferred(), B: deferred() };
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(CASES)("%s 크론의 기간별 조회", (_name, path, app) => {
  test("모든 기간의 조회를 함께 시작하고, 나중 기간이 먼저 끝나도 원래 기간 순서로 발송한다", async () => {
    const pending = app.fetch(
      new Request(new URL(path, "https://example.test"), {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );

    await vi.waitFor(() => expect(state.started).toEqual(["A", "B"]));

    state.gates.B?.resolve(
      new Map([["b1", { studentProfileId: "student-b" }]]),
    );
    state.gates.A?.resolve(
      new Map([["a1", { studentProfileId: "student-a" }]]),
    );
    const res = await pending;

    expect(res.status).toBe(200);
    expect(state.sent).toEqual(["student-a", "student-b"]);
  });
});
