import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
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

const GEOMETRY: Record<string, { left: number; width: number }> = {
  "나의 서비스": { left: 0, width: 100 },
  "결제 내역": { left: 100, width: 200 },
  "내 정보": { left: 300, width: 80 },
};
const NAV_WIDTH = 320;

function mockGeometry() {
  const geometryOf = (el: HTMLElement) =>
    Object.entries(GEOMETRY).find(([label]) =>
      el.textContent?.startsWith(label),
    )?.[1];
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
    function (this: HTMLElement) {
      return geometryOf(this)?.left ?? 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return geometryOf(this)?.width ?? 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.tagName === "NAV" ? NAV_WIDTH : 0;
    },
  );
}

describe("MyPageTabs 활성 탭 스크롤", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("활성 탭이 화면 밖이면 nav 를 가로로 스크롤해 가운데에 둔다", () => {
    mockGeometry();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { rerender } = render(
      <MemoryRouter>
        <MyPageTabs tabs={TABS} activeTab="profile" />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation");

    // 300 - (320 - 80) / 2
    expect(nav.scrollLeft).toBe(180);

    rerender(
      <MemoryRouter>
        <MyPageTabs tabs={TABS} activeTab="services" />
      </MemoryRouter>,
    );
    // 가운데 맞춤이 음수면 0 에서 멈춘다
    expect(nav.scrollLeft).toBe(0);

    rerender(
      <MemoryRouter>
        <MyPageTabs tabs={TABS} activeTab="payments" />
      </MemoryRouter>,
    );
    // 100 - (320 - 200) / 2
    expect(nav.scrollLeft).toBe(40);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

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
