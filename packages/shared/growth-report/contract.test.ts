import { describe, expect, test } from "vitest";
import { growthReport } from "#shared/growth-report/contract.js";

function report(status: string) {
  return {
    id: "r-1",
    profileId: "p-1",
    studentName: null,
    email: null,
    status: "completed",
    currentStep: 8,
    track: null,
    issuedAt: null,
    lastActivityAt: "t",
    ledgerId: null,
    ledgerReversedAt: null,
    terminal: null,
    progress: [{ step: 1, label: "설문", status, attempts: 1 }],
  };
}

describe("growthReport 계약", () => {
  test("단계 상태는 정해진 값만 받는다", () => {
    const base = growthReport.safeParse(report("running"));
    expect(base.success, JSON.stringify(base.error?.issues)).toBe(true);
    expect(growthReport.safeParse(report("done")).success).toBe(false);
  });
});
