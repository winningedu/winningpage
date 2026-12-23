// 현황 헬퍼가 서로 필요하지 않은 읽기를 함께 시작하는지 본다. 학생이 100명을 넘으면 묶음마다 읽는다.

import { describe, expect, test, vi } from "vitest";
import { createGatedClient } from "#api/_lib/console/clientTestKit.js";
import { loadDiagnosisStatus } from "#api/_lib/console/diagnosisStatus.js";
import { loadGoalStatus } from "#api/_lib/console/goalStatus.js";
import { loadGrowthStatus } from "#api/_lib/console/growthStatus.js";
import { loadPerformanceStatus } from "#api/_lib/console/performanceStatus.js";
import { loadSelfevalStatus } from "#api/_lib/console/sessionStatus.js";

const IDS = Array.from({ length: 150 }, (_, i) => `s${i}`);
const count = (tables: string[], table: string) =>
  tables.filter((t) => t === table).length;

describe("loadDiagnosisStatus", () => {
  test("reads the chunks of 100 students together", async () => {
    const gate = createGatedClient(["diagnosis_reports#1"]);
    const pending = loadDiagnosisStatus(gate.admin, IDS);

    await vi.waitFor(
      () => expect(count(gate.tables(), "diagnosis_reports")).toBe(2),
      { timeout: 300 },
    );
    gate.release();
    expect((await pending).size).toBe(0);
  });
});

describe("loadSelfevalStatus", () => {
  test("reads the chunks of 100 students together", async () => {
    const gate = createGatedClient(["selfeval_sessions#1"]);
    const pending = loadSelfevalStatus(gate.admin, IDS);

    await vi.waitFor(
      () => expect(count(gate.tables(), "selfeval_sessions")).toBe(2),
      { timeout: 300 },
    );
    gate.release();
    expect((await pending).size).toBe(0);
  });
});

describe("loadGrowthStatus", () => {
  test("reads the chunks of 100 students together", async () => {
    const gate = createGatedClient(["growth_reports#1"]);
    const pending = loadGrowthStatus(gate.admin, IDS);

    await vi.waitFor(
      () => expect(count(gate.tables(), "growth_reports")).toBe(2),
      { timeout: 300 },
    );
    gate.release();
    expect((await pending).size).toBe(0);
  });
});

describe("loadPerformanceStatus", () => {
  test("reads the session chunks of 100 students together", async () => {
    const gate = createGatedClient(["performance_sessions#1"]);
    const pending = loadPerformanceStatus(gate.admin, IDS);

    await vi.waitFor(
      () => expect(count(gate.tables(), "performance_sessions")).toBe(2),
      { timeout: 300 },
    );
    gate.release();
    expect((await pending).size).toBe(0);
  });
});

describe("loadGoalStatus", () => {
  test("reads the goal rows and states while the time zones are loading", async () => {
    const gate = createGatedClient(["profiles"]);
    const pending = loadGoalStatus(gate.admin, IDS.slice(0, 5), new Date(), {
      streak: true,
    });

    await vi.waitFor(
      () => {
        const tables = gate.tables();
        expect(tables).toContain("goal_students");
        expect(tables).toContain("goal_student_state");
      },
      { timeout: 300 },
    );
    gate.release();
    expect((await pending).size).toBe(0);
  });

  test("reads the chunks of 100 students together", async () => {
    const gate = createGatedClient(["profiles#1"]);
    const pending = loadGoalStatus(gate.admin, IDS);

    await vi.waitFor(() => expect(count(gate.tables(), "profiles")).toBe(2), {
      timeout: 300,
    });
    gate.release();
    expect((await pending).size).toBe(0);
  });
});
