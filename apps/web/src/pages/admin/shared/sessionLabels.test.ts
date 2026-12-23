import { describe, expect, test } from "vitest";

import {
  canRecover,
  ledgerLabel,
  SESSION_STATUS_OPTIONS,
  statusLabel,
  stepStatusLabel,
} from "@/pages/admin/shared/sessionLabels";

describe("sessionLabels", () => {
  test("상태와 단계 상태의 이름표를 준다", () => {
    expect(SESSION_STATUS_OPTIONS.map(statusLabel)).toEqual([
      "초안",
      "진행 중",
      "완료",
      "종결",
    ]);
    expect(statusLabel("unknown")).toBe("unknown");
    expect(stepStatusLabel("failed")).toBe("실패");
  });

  test("원장 상태를 없음, 차감, 복구됨으로 나눈다", () => {
    expect(ledgerLabel({ ledgerId: null, ledgerReversedAt: null })).toBe(
      "없음",
    );
    expect(ledgerLabel({ ledgerId: "l", ledgerReversedAt: null })).toBe("차감");
    expect(
      ledgerLabel({ ledgerId: "l", ledgerReversedAt: "2026-01-01T00:00:00Z" }),
    ).toBe("복구됨");
  });

  test("종결 사유가 있는 archived 세션만 복구할 수 있다", () => {
    expect(canRecover({ status: "archived", terminal: {} })).toBe(true);
    expect(canRecover({ status: "archived", terminal: null })).toBe(false);
    expect(canRecover({ status: "completed", terminal: {} })).toBe(false);
  });
});
