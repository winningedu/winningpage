import { describe, expect, test } from "vitest";
import { inquirySession } from "#shared/inquiry-session/contract.js";

function session(status: string) {
  return {
    id: "s-1",
    profileId: "p-1",
    studentName: null,
    email: null,
    status: "completed",
    currentStep: 6,
    subject: "국어",
    topicTitle: null,
    completedAt: null,
    lastActivityAt: "t",
    ledgerId: null,
    ledgerReversedAt: null,
    terminal: null,
    evaluationCount: 0,
    topicRoundCount: 0,
    generation: {
      modes: {
        design_report: {
          status,
          attempts: 1,
          startedAt: null,
          finishedAt: null,
          issues: [],
        },
      },
      terminal: null,
    },
  };
}

describe("inquirySession 계약", () => {
  test("생성 모드 상태는 정해진 값만 받는다", () => {
    const base = inquirySession.safeParse(session("ok"));
    expect(base.success, JSON.stringify(base.error?.issues)).toBe(true);
    expect(inquirySession.safeParse(session("done")).success).toBe(false);
  });
});
