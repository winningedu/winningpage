// loadContextInputs: 활동, 프로필, 직전 완료 회차 읽기를 함께 시작하고, 오류는 읽던 순서대로 낸다.

import { describe, expect, test } from "vitest";
import { createRecorder } from "#api/_lib/adminRoute.testkit.js";
import {
  loadContextInputs,
  type ReportDbRow,
} from "#api/_lib/growth/report/reportDb.js";

const row = {
  id: "r1",
  profile_id: "u1",
  track: "고2",
  survey_answers: null,
  activity_ids: ["a1"],
  grade_inputs: null,
  created_at: "2026-10-01T00:00:00Z",
  status: "in_progress",
  current_step: 1,
  step_state: {},
  signals: null,
  narrative_theme: null,
  grade_subthemes: null,
  stage: null,
  consistency: null,
  axis_scores: null,
  sections: null,
  ledger_id: null,
  ledger_reversed_at: null,
  model_attempt_count: 0,
} as unknown as ReportDbRow;

const ok = { data: [], error: null };

function db(tables: Parameters<typeof createRecorder>[0]) {
  const recorder = createRecorder(tables);
  return { recorder, client: { from: recorder.from } as never };
}

describe("loadContextInputs", () => {
  test("활동, 프로필, 직전 회차 읽기를 첫 읽기가 끝나기 전에 모두 시작한다", async () => {
    const { recorder, client } = db({
      activity_records: () => ok,
      student_profiles: () => ({ data: null, error: null }),
      growth_reports: () => ({ data: [], error: null }),
    });
    const pending = loadContextInputs(
      client,
      "u1",
      row,
      "2026-10-02T00:00:00Z",
    );
    await Promise.resolve();
    expect(recorder.queries.map((q) => q.table).sort()).toEqual([
      "activity_records",
      "growth_reports",
      "student_profiles",
    ]);
    await pending;
  });

  test("활동 읽기 오류가 프로필, 직전 회차 오류보다 먼저 나온다", async () => {
    const { client } = db({
      activity_records: () => ({ data: null, error: { message: "활동 down" } }),
      student_profiles: () => ({
        data: null,
        error: { message: "프로필 down" },
      }),
      growth_reports: () => ({ data: null, error: { message: "회차 down" } }),
    });
    await expect(
      loadContextInputs(client, "u1", row, "2026-10-02T00:00:00Z"),
    ).rejects.toThrow("활동 down");
  });

  test("프로필 읽기 오류가 직전 회차 오류보다 먼저 나온다", async () => {
    const { client } = db({
      activity_records: () => ok,
      student_profiles: () => ({
        data: null,
        error: { message: "프로필 down" },
      }),
      growth_reports: () => ({ data: null, error: { message: "회차 down" } }),
    });
    await expect(
      loadContextInputs(client, "u1", row, "2026-10-02T00:00:00Z"),
    ).rejects.toThrow("프로필 down");
  });
});
