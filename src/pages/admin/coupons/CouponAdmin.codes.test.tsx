// 쿠폰 사용내역 창의 만든 코드 보기와 내보내기(CPN-05#4).

import "@testing-library/jest-dom/vitest";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const requestAccess = vi.hoisted(() => vi.fn());

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);
// 사유, 비밀번호, 접근 기록의 순서는 SensitiveActionGate.test 가 확인한다. 여기서는 무엇을 부탁하는지만 본다.
vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({ requestAccess, gate: null }),
}));

import { toast } from "@/components/ui/toast";
import { callsTo, on, resetApi } from "@/pages/admin/coupons/fakeApi";
import { couponRow, renderCoupons } from "@/pages/admin/coupons/testKit";

const randomRow = {
  ...couponRow,
  title: "선물 쿠폰",
  code_shape: "random",
  max_redemptions: 2,
  valid_from: "2026-12-01",
  valid_until: "2026-12-31",
};
const codes = [
  { code: "AAAA-BBBB-CCCC-DDDD" },
  { code: "EEEE-FFFF-GGGG-HHHH" },
];

beforeEach(() => {
  resetApi();
  requestAccess.mockReset();
  on("GET", "admin/coupons/c1", randomRow);
  on("GET", "admin/coupons/c1/redemptions", { items: [] });
  on("GET", "admin/coupons/c1/codes", { items: codes });
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

const open = (canEdit = true) =>
  renderCoupons("/admin/coupons/c1/history", canEdit);

describe("쿠폰 사용내역 창의 만든 코드", () => {
  test("CPN-05#4.2 CPN-01#9.3 무작위 코드 쿠폰의 만든 코드를 보여 준다", async () => {
    open();
    expect(await screen.findByText("AAAA-BBBB-CCCC-DDDD")).toBeVisible();
    expect(screen.getByText("EEEE-FFFF-GGGG-HHHH")).toBeVisible();
    expect(screen.getByRole("region", { name: "만든 코드" })).toBeVisible();
  });

  test("CPN-05#4.2 무작위 코드가 아닌 쿠폰은 코드를 읽지도 보이지도 않는다", async () => {
    on("GET", "admin/coupons/c1", couponRow);
    open();
    await screen.findByText("gift-1");
    expect(callsTo("GET", "admin/coupons/c1/codes")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "내보내기" })).toBeNull();
  });
});
