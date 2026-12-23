import { describe, expect, test } from "vitest";
import { grantResultText } from "@/pages/admin/shared/grantResult";

const BASE = {
  quotaTotal: 3,
  quotaUsed: 1,
  quotaRemaining: 2,
  planEndsAt: "2027-03-15T03:00:00Z",
  planLabel: null,
};

describe("grantResultText", () => {
  test("회차와 종료일이 있으면 남은 회차와 이용 기간을 문장으로 쓴다", () => {
    expect(grantResultText(BASE)).toBe(
      "부여했습니다. 남은 회차 2/3회, 이용 기간 2027-03-15까지.",
    );
  });

  test("회차가 null 이면 회차 무제한이라고 쓴다", () => {
    expect(
      grantResultText({ ...BASE, quotaTotal: null, quotaRemaining: null }),
    ).toBe("부여했습니다. 남은 회차 무제한, 이용 기간 2027-03-15까지.");
  });

  test("종료일이 null 이면 기간 무제한이라고 쓴다", () => {
    expect(grantResultText({ ...BASE, planEndsAt: null })).toBe(
      "부여했습니다. 남은 회차 2/3회, 이용 기간 무제한.",
    );
  });

  test("이용권 이름이 있으면 뒤에 붙인다", () => {
    expect(grantResultText({ ...BASE, planLabel: "수동 부여" })).toBe(
      "부여했습니다. 남은 회차 2/3회, 이용 기간 2027-03-15까지, 이용권 수동 부여.",
    );
  });

  test("사용 횟수까지 null 이면 현황을 모른다고 쓰고 무제한으로 단정하지 않는다", () => {
    expect(
      grantResultText({
        quotaTotal: null,
        quotaUsed: null,
        quotaRemaining: null,
        planEndsAt: null,
        planLabel: null,
      }),
    ).toBe("부여했습니다. 이용권 현황은 확인하지 못했습니다.");
  });
});
