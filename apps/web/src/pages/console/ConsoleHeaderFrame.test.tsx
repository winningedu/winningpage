// 콘솔 헤더 틀: 인쇄 화면이 위쪽 4rem 여백을 걷어낼 수 있도록 본문 칸에 이름표를 둔다.

import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it, vi } from "vitest";
import { site } from "@/config/site";
import { ENTRY_A } from "@/lib/premium-entry/entry.testkit";
import { saveEntry } from "@/lib/premium-entry/state";

vi.mock("@/components/Header", () => ({ default: () => <header /> }));

import ConsoleHeaderFrame from "@/pages/console/ConsoleHeaderFrame";

it("본문 칸은 pt-16 을 유지하고 console-frame-body 이름표를 가진다", () => {
  const router = createMemoryRouter(
    [{ path: "/", Component: ConsoleHeaderFrame, children: [{ index: true }] }],
    { initialEntries: ["/"] },
  );
  const { container } = render(<RouterProvider router={router} />);
  const body = container.querySelector(".console-frame-body");
  expect(body?.classList.contains("pt-16")).toBe(true);
});

it.each([
  [true, "/premium/notifications"],
  [false, undefined],
])(
  "NOTI-007 프리미엄 사이트(%s)의 콘솔에만 알림함 링크가 있다",
  (premium, href) => {
    const base = site.features.premiumSite;
    site.features.premiumSite = premium;
    const router = createMemoryRouter([
      { path: "/", Component: ConsoleHeaderFrame },
    ]);
    render(<RouterProvider router={router} />);
    const link = screen.queryByRole("link", { name: "알림함" });
    expect(link?.getAttribute("href")).toBe(href);
    site.features.premiumSite = base;
  },
);

it("학생 계정에 들어가 있는 동안에는 알림함 링크가 없다", () => {
  const base = site.features.premiumSite;
  site.features.premiumSite = true;
  saveEntry(ENTRY_A);
  const router = createMemoryRouter([
    { path: "/", Component: ConsoleHeaderFrame },
  ]);
  render(<RouterProvider router={router} />);
  expect(screen.queryByRole("link", { name: "알림함" })).toBeNull();
  sessionStorage.clear();
  site.features.premiumSite = base;
});
