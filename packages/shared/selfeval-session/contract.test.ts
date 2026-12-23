import { describe, expect, test } from "vitest";
import { selfevalSessionDetail } from "#shared/selfeval-session/contract.js";

const detail = {
  session: {
    id: "s-1",
    status: "completed",
    current_step: 6,
    ledger_id: null,
    ledger_reversed_at: null,
  },
  studentName: null,
  email: null,
  terminal: null,
  progress: [{ step: "1", label: "입력", status: "ok", attempts: 1 }],
  activities: [],
  reports: [
    { id: "r-1", type: "final", revision: 1, score: null, createdAt: "t" },
  ],
};

describe("selfevalSessionDetail 계약", () => {
  test("단계 상태와 리포트 유형은 정해진 값만 받는다", () => {
    expect(selfevalSessionDetail.safeParse(detail).success).toBe(true);
    const badStep = {
      ...detail,
      progress: [{ step: "1", label: "입력", status: "done", attempts: 1 }],
    };
    expect(selfevalSessionDetail.safeParse(badStep).success).toBe(false);
    const badType = {
      ...detail,
      reports: [{ ...detail.reports[0], type: "draft" }],
    };
    expect(selfevalSessionDetail.safeParse(badType).success).toBe(false);
  });
});
