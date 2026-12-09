import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import MyPageTabs from "./MyPageTabs";

const TABS = [
  { key: "services", label: "나의 서비스" },
  {
    key: "payments",
    label: "결제 내역",
    badges: [
      { label: "결제 요청", count: 1 },
      { label: "환불 요청", count: 2 },
    ],
  },
  { key: "profile", label: "내 정보" },
];

function renderTabs() {
  return render(
    <MemoryRouter>
      <MyPageTabs tabs={TABS} activeTab="payments" />
    </MemoryRouter>,
  );
}

describe("MyPageTabs 모바일 줄바꿈", () => {
  it("탭 글자는 모바일에서 작게 한 줄로, sm 이상에서 원래 크기와 여백이다", () => {
    renderTabs();

    for (const tab of TABS) {
      const link = screen.getByRole("link", { name: new RegExp(tab.label) });
      expect(link).toHaveClass("whitespace-nowrap");
      expect(link).toHaveClass("sm:text-[1.5rem]", "sm:p-6");
      expect(link).not.toHaveClass("text-[1.5rem]");
      expect(link).not.toHaveClass("p-6");
    }
  });

  it("탭이 넘치면 nav 가 가로로 스크롤된다", () => {
    renderTabs();

    expect(screen.getByRole("navigation")).toHaveClass("overflow-x-auto");
  });

  it("활성 탭만 aria-current 를 가진다", () => {
    renderTabs();

    expect(screen.getByRole("link", { name: /결제 내역/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "내 정보" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
