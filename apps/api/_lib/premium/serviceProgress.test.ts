// 서비스 6종의 작성 전, 진행, 완료 판정(프리미엄 콘솔 목록과 종합현황표가 같이 쓴다).

import { describe, expect, test } from "vitest";
import {
  createFakeAdmin,
  createKitState,
  matchRows,
} from "#api/_lib/console/consoleTestKit.js";
import {
  loadCompletedReports,
  loadServiceProgress,
} from "#api/_lib/premium/serviceProgress.js";

type Rows = Record<string, unknown>[];

const fakeAdmin = (tables: Record<string, Rows>) => {
  const state = createKitState();
  for (const name of [
    "diagnosis_attempts",
    "diagnosis_reports",
    "goal_students",
    "growth_profiles",
    "growth_reports",
    "performance_sessions",
    "selfeval_sessions",
    "inquiry_sessions",
  ]) {
    state.rows[name] = (f) => matchRows(tables[name] ?? [], f);
  }
  return createFakeAdmin(state) as never;
};

const load = (tables: Record<string, Rows>, ids: string[]) =>
  loadServiceProgress(fakeAdmin(tables), ids);

const all = (value: string) => ({
  diagnosis: value,
  goal: value,
  growth: value,
  performance: value,
  selfeval: value,
  inquiry: value,
});

describe("loadServiceProgress", () => {
  test("a student without records has not started any service", async () => {
    const progress = await load({}, ["s1"]);

    expect(progress.get("s1")).toEqual(all("not_started"));
  });

  test("finished records make every service done", async () => {
    const mine = { profile_id: "s1", status: "completed" };
    const progress = await load(
      {
        diagnosis_attempts: [{ profile_id: "s1" }],
        diagnosis_reports: [{ profile_id: "s1" }],
        goal_students: [{ profile_id: "s1", status: "active" }],
        growth_reports: [mine],
        performance_sessions: [mine],
        selfeval_sessions: [mine],
        inquiry_sessions: [mine],
      },
      ["s1"],
    );

    expect(progress.get("s1")).toEqual(all("done"));
  });

  test("unfinished records make every service in progress", async () => {
    const mine = { profile_id: "s1", status: "in_progress" };
    const progress = await load(
      {
        diagnosis_attempts: [{ profile_id: "s1" }],
        goal_students: [{ profile_id: "s1", status: "awaiting_cuts" }],
        growth_reports: [mine],
        performance_sessions: [mine],
        selfeval_sessions: [mine],
        inquiry_sessions: [mine],
      },
      ["s1"],
    );

    expect(progress.get("s1")).toEqual(all("in_progress"));
  });

  test("draft and archived sessions do not count, and a saved growth survey is in progress", async () => {
    const progress = await load(
      {
        growth_profiles: [
          { profile_id: "s1", survey_saved_at: "2026-03-01T00:00:00Z" },
        ],
        performance_sessions: [{ profile_id: "s1", status: "draft" }],
        selfeval_sessions: [{ profile_id: "s1", status: "archived" }],
      },
      ["s1"],
    );

    expect(progress.get("s1")).toEqual({
      ...all("not_started"),
      growth: "in_progress",
    });
  });

  test("an issued growth report stays done after it was archived", async () => {
    const progress = await load(
      {
        growth_reports: [
          {
            profile_id: "s1",
            status: "archived",
            issued_at: "2026-03-01T00:00:00Z",
          },
        ],
      },
      ["s1"],
    );

    expect(progress.get("s1")?.growth).toBe("done");
  });
});

describe("loadCompletedReports", () => {
  const day = (d: number) => `2026-03-0${d}T00:00:00Z`;

  test("lists only finished records, newest first, with the id of each viewer", async () => {
    const reports = await loadCompletedReports(
      fakeAdmin({
        diagnosis_attempts: [{ id: "a0", profile_id: "s1" }],
        diagnosis_reports: [
          { attempt_id: "d1", profile_id: "s1", created_at: day(1) },
        ],
        goal_students: [
          {
            profile_id: "s1",
            status: "active",
            created_at: day(1),
            onboarded_at: day(2),
          },
        ],
        growth_reports: [
          {
            id: "g1",
            profile_id: "s1",
            status: "archived",
            created_at: day(1),
            issued_at: day(3),
          },
        ],
        performance_sessions: [
          {
            id: "p1",
            profile_id: "s1",
            status: "completed",
            created_at: day(1),
            updated_at: day(4),
          },
          {
            id: "p2",
            profile_id: "s1",
            status: "in_progress",
            created_at: day(1),
            updated_at: day(9),
          },
        ],
        selfeval_sessions: [
          {
            id: "e1",
            profile_id: "s1",
            status: "completed",
            created_at: day(1),
            updated_at: day(8),
            completed_at: day(5),
          },
        ],
        inquiry_sessions: [
          {
            id: "i1",
            profile_id: "s1",
            status: "completed",
            created_at: day(1),
            updated_at: day(6),
            completed_at: null,
          },
        ],
      }),
      "s1",
    );

    expect(
      reports.map(({ service, id, completedAt }) => [service, id, completedAt]),
    ).toEqual([
      ["inquiry", "i1", day(6)],
      ["selfeval", "e1", day(5)],
      ["performance", "p1", day(4)],
      ["growth", "g1", day(3)],
      ["goal", null, day(2)],
      ["diagnosis", "d1", day(1)],
    ]);
  });
});
