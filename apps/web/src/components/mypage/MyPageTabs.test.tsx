import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import MyPageTabs from "@/components/mypage/MyPageTabs";

interface MyPageTabItem {
  key: string;
  label: string;
  badges?: Array<{ label: string; count: number }>;
}

const TABS: MyPageTabItem[] = [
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

interface Geometry {
  left: number;
  width: number;
}

const NAV_WIDTH = 320;
const NAV_LEFT = 16;
// 레이아웃 기준 위치(스크롤 0 일 때 nav 안쪽 left). 테스트마다 바꿀 수 있다.
let layout: Record<string, Geometry> = {};
let scrollWidth = 0;

function mockGeometry(next: Record<string, Geometry>, nextScrollWidth: number) {
  layout = next;
  scrollWidth = nextScrollWidth;
  const geometryOf = (el: HTMLElement) =>
    Object.entries(layout).find(([label]) =>
      el.textContent?.startsWith(label),
    )?.[1];
  // offsetLeft 는 body 기준처럼 일부러 틀린 값을 준다
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(
    function (this: HTMLElement) {
      return (geometryOf(this)?.left ?? 0) + 500;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.tagName === "NAV" ? NAV_WIDTH : 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.tagName === "NAV" ? scrollWidth : 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.tagName === "NAV") {
        return new DOMRect(NAV_LEFT, 0, NAV_WIDTH, 50);
      }
      const nav = document.querySelector("nav");
      const geometry = geometryOf(this);
      if (!nav || !geometry) return new DOMRect();
      return new DOMRect(
        NAV_LEFT + geometry.left - nav.scrollLeft,
        0,
        geometry.width,
        50,
      );
    },
  );
}

const BASE_LAYOUT = {
  "나의 서비스": { left: 0, width: 100 },
  "결제 내역": { left: 100, width: 200 },
  "내 정보": { left: 300, width: 80 },
};

function wrap(tabs: MyPageTabItem[], activeTab: string) {
  return (
    <MemoryRouter>
      <MyPageTabs tabs={tabs} activeTab={activeTab} />
    </MemoryRouter>
  );
}

describe("MyPageTabs 활성 탭 스크롤", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("nav 기준 rect 로 활성 탭을 가운데에 두고 끝에서 멈춘다", () => {
    mockGeometry(BASE_LAYOUT, 430);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const { rerender } = render(wrap(TABS, "profile"));
    const nav = screen.getByRole("navigation");

    // 300 - (320 - 80) / 2 = 180, 최대 430 - 320 = 110 에서 멈춘다
    expect(nav.scrollLeft).toBe(110);

    rerender(wrap(TABS, "services"));
    // 가운데 맞춤이 음수면 0 에서 멈춘다
    expect(nav.scrollLeft).toBe(0);

    rerender(wrap(TABS, "payments"));
    // 100 - (320 - 200) / 2
    expect(nav.scrollLeft).toBe(40);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("0 이 아닌 scrollLeft 에서 시작해도 같은 위치로 맞춘다", () => {
    mockGeometry(BASE_LAYOUT, 430);
    const { rerender } = render(wrap(TABS, "services"));
    const nav = screen.getByRole("navigation");
    nav.scrollLeft = 19;

    rerender(wrap(TABS, "payments"));

    expect(nav.scrollLeft).toBe(40);
  });

  it("배지가 늘어 탭 폭이 바뀌면 같은 활성 탭을 다시 맞춘다", () => {
    mockGeometry(BASE_LAYOUT, 500);
    const { rerender } = render(wrap(TABS, "profile"));
    const nav = screen.getByRole("navigation");
    // 300 - 120
    expect(nav.scrollLeft).toBe(180);

    // 앞 탭에 배지가 붙어 내 정보 탭이 100 오른쪽으로 밀린다
    layout = { ...BASE_LAYOUT, "내 정보": { left: 400, width: 80 } };
    scrollWidth = 650;
    const withBadge: MyPageTabItem[] = [
      {
        key: "services",
        label: "나의 서비스",
        badges: [{ label: "알림", count: 1 }],
      },
      ...TABS.slice(1),
    ];
    rerender(wrap(withBadge, "profile"));

    // 400 - 120
    expect(nav.scrollLeft).toBe(280);
  });
});

describe("MyPageTabs nav 크기 변화", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("nav 크기가 바뀌면 활성 탭을 다시 맞추고 정리 때 observer 를 끊는다", () => {
    let notify: () => void = () => {};
    const observe = vi.fn();
    const disconnect = vi.fn();
    class FakeResizeObserver {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    mockGeometry(BASE_LAYOUT, 500);
    const { unmount } = render(wrap(TABS, "profile"));
    const nav = screen.getByRole("navigation");
    expect(observe).toHaveBeenCalledWith(nav);
    // 300 - 120
    expect(nav.scrollLeft).toBe(180);

    // 폰트가 늦게 로드돼 활성 탭이 오른쪽으로 밀린다. 탭 구성은 그대로다
    layout = { ...BASE_LAYOUT, "내 정보": { left: 400, width: 80 } };
    scrollWidth = 650;
    notify();

    // 400 - 120
    expect(nav.scrollLeft).toBe(280);

    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it("ResizeObserver 가 없어도 깨지지 않는다", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    mockGeometry(BASE_LAYOUT, 430);

    render(wrap(TABS, "profile"));

    expect(screen.getByRole("navigation").scrollLeft).toBe(110);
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
