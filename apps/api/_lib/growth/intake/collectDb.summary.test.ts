// computeSummary: 다섯 읽기를 함께 시작하고, 설정이 없으면 GrowthSettingError 가 다른 읽기 오류보다 먼저 나온다.

import { describe, expect, test, vi } from "vitest";
import { createRecorder } from "#api/_lib/adminRoute.testkit.js";
import { GrowthSettingError } from "#api/_lib/growth/intake/appSettings.js";
import { computeSummary } from "#api/_lib/growth/intake/collectDb.js";

const body = { action: "summary", track: "고2", directGrades: null } as const;

function db(tables: Parameters<typeof createRecorder>[0]) {
  const recorder = createRecorder(tables);
  return { recorder, db: { from: recorder.from } as never };
}

describe("computeSummary", () => {
  test("다섯 읽기를 첫 읽기가 끝나기 전에 모두 시작한다", async () => {
    const { recorder, db: client } = db({
      app_settings: () => ({ data: { value: { enough: 5 } }, error: null }),
      activity_records: () => ({ data: [], error: null }),
      growth_uploads: () => ({ data: [], error: null }),
      student_profiles: () => ({ data: null, error: null }),
      goal_students: () => ({ data: null, error: null }),
    });
    const pending = computeSummary(client, "u1", body);
    await Promise.resolve();
    expect(recorder.queries.map((q) => q.table).sort()).toEqual([
      "activity_records",
      "app_settings",
      "goal_students",
      "growth_uploads",
      "student_profiles",
    ]);
    await pending;
  });

  test("설정이 없으면 다른 읽기가 실패해도 설정 오류가 나온다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db: client } = db({
      app_settings: () => ({ data: null, error: null }),
      activity_records: () => ({ data: null, error: { message: "down" } }),
      growth_uploads: () => ({ data: [], error: null }),
      student_profiles: () => ({ data: null, error: null }),
      goal_students: () => ({ data: null, error: null }),
    });
    await expect(computeSummary(client, "u1", body)).rejects.toBeInstanceOf(
      GrowthSettingError,
    );
  });
});
