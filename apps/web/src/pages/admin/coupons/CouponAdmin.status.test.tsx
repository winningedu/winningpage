// 쿠폰 목록의 상태 칸. 임시저장 중, 대기, 진행 중, 종료(CPN-01#8)를 관리자의 시간대 오늘로 가른다.

import "@testing-library/jest-dom/vitest";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const zone = vi.hoisted(() => ({ current: "Asia/Seoul" }));

vi.mock("@winning/core/time/zone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@winning/core/time/zone.js")>()),
  browserTimeZone: () => zone.current,
}));

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import { on, resetApi } from "@/pages/admin/coupons/fakeApi";
import {
  couponRow,
  listBody,
  renderCoupons,
} from "@/pages/admin/coupons/testKit";

beforeEach(() => {
  resetApi();
  zone.current = "Asia/Seoul";
  vi.useFakeTimers({ toFake: ["Date"] });
  // 서울은 12월 11일, 로스앤젤레스는 12월 10일인 순간.
  vi.setSystemTime(new Date("2026-12-10T20:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

// 쿠폰 한 건짜리 목록을 그리고 상태 칸 글자를 읽는다.
async function statusOf(over: Record<string, unknown>) {
  on("GET", "admin/coupons", listBody({ items: [{ ...couponRow, ...over }] }));
  const view = renderCoupons();
  await screen.findByText("선물 쿠폰");
  const headers = screen.getAllByRole("columnheader");
  const index = headers.indexOf(
    screen.getByRole("columnheader", { name: "상태" }),
  );
  const row = screen.getAllByRole("row")[1] as HTMLElement;
  const text = row.querySelectorAll("td")[index]?.textContent;
  view.unmount();
  return text;
}

test.each([
  ["임시저장 쿠폰", { is_draft: true, is_active: false }, "임시저장 중"],
  ["시작일이 내일", { valid_from: "2026-12-12" }, "대기"],
  ["시작일이 오늘", { valid_from: "2026-12-11" }, "진행 중"],
  ["마감일이 오늘", { valid_until: "2026-12-11" }, "진행 중"],
  ["마감일이 어제", { valid_until: "2026-12-10" }, "종료"],
  [
    "관리자가 종료",
    { ended_at: "2026-12-01T00:00:00Z", is_active: false },
    "종료",
  ],
  [
    "시작 전에 종료",
    {
      valid_from: "2026-12-12",
      ended_at: "2026-12-01T00:00:00Z",
      is_active: false,
    },
    "종료",
  ],
  ["판매를 끈 쿠폰", { is_active: false }, "종료"],
])("%s 이면 상태 칸이 명세의 값이다", async (_label, over, expected) => {
  expect(await statusOf(over)).toBe(expected);
});

test("대기와 진행 중은 관리자의 시간대 오늘로 가른다", async () => {
  expect(await statusOf({ valid_from: "2026-12-11" })).toBe("진행 중");
  zone.current = "America/Los_Angeles";
  expect(await statusOf({ valid_from: "2026-12-11" })).toBe("대기");
});
