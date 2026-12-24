// 콘솔 헤더 틀: 인쇄 화면이 위쪽 4rem 여백을 걷어낼 수 있도록 본문 칸에 이름표를 둔다.
// 헤더는 사이트를 따른다(COM-002, COM-013, COM-019).

import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { site } from "@/config/site";
import { ENTRY_A } from "@/lib/premium-entry/entry.testkit";
import { saveEntry } from "@/lib/premium-entry/state";

vi.mock("@/components/Header", () => ({
  default: () => <header data-testid="main-header" />,
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ session: { user: { id: "u1" } }, isReady: true }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({
    data: { name: "박지훈", member_type: "teacher", role: "user" },
  }),
}));

import ConsoleHeaderFrame from "@/pages/console/ConsoleHeaderFrame";

const basePremium = site.features.premiumSite;
afterEach(() => {
  site.features.premiumSite = basePremium;
  sessionStorage.clear();
});

function renderFrame(premium: boolean) {
  site.features.premiumSite = premium;
  const router = createMemoryRouter(
    [{ path: "/", Component: ConsoleHeaderFrame, children: [{ index: true }] }],
    { initialEntries: ["/"] },
  );
  return render(<RouterProvider router={router} />);
}

it.each([true, false])(
  "본문 칸은 pt-16 을 유지하고 console-frame-body 이름표를 가진다(프리미엄 %s)",
  (premium) => {
    const { container } = renderFrame(premium);
    const body = container.querySelector(".console-frame-body");
    expect(body?.classList.contains("pt-16")).toBe(true);
  },
);

it("프리미엄 콘솔은 프리미엄 헤더를 써서 이용신청과 관리자 메뉴가 없다", () => {
  const { container } = renderFrame(true);
  expect(screen.queryByTestId("main-header")).toBeNull();
  // 인쇄 화면은 바로 아래의 header 를 감춘다.
  expect(container.querySelector(":scope > header")).not.toBeNull();
  expect(screen.queryByText(/이용신청|관리자/)).toBeNull();
});

it("NOTI-007 프리미엄 콘솔에는 알림함 링크가 하나 있다", () => {
  renderFrame(true);
  expect(
    screen.getByRole("link", { name: "알림함" }).getAttribute("href"),
  ).toBe("/premium/notifications");
});

it("다른 사이트의 콘솔은 본 사이트 헤더를 쓰고 알림함 링크가 없다", () => {
  renderFrame(false);
  expect(screen.getByTestId("main-header")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "알림함" })).toBeNull();
});

it("학생 계정에 들어가 있는 동안에는 알림함 링크가 없다", () => {
  saveEntry(ENTRY_A);
  renderFrame(true);
  expect(screen.queryByRole("link", { name: "알림함" })).toBeNull();
});
