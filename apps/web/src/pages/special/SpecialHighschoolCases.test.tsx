import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import SpecialHighschoolCases from "@/pages/special/SpecialHighschoolCases";

vi.mock("@/components/admission/AcceptanceRateHero", () => ({
  default: () => null,
}));
vi.mock("@/components/special/SpecialHighschoolCaseCard", () => ({
  default: () => null,
}));
const api = vi.hoisted(() => ({
  cases: [] as unknown[],
  case: null as unknown,
  rates: [] as unknown[],
  logos: [] as unknown[],
  special: [] as unknown[],
  specialTotal: 0,
  specialTypes: [] as string[],
  calls: [] as { path: string; options: unknown }[],
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/board/admissionApi.testkit")).admissionApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    api,
  ),
);

let search = "";
function LocationProbe() {
  search = decodeURIComponent(useLocation().search);
  return null;
}

function renderPage(url = "/special") {
  render(
    <MemoryRouter initialEntries={[url]}>
      <SpecialHighschoolCases />
      <LocationProbe />
    </MemoryRouter>,
    { wrapper: QueryTestProvider },
  );
}

const lastQuery = () =>
  (api.calls.at(-1)?.options as { searchParams: unknown } | undefined)
    ?.searchParams;
const pageButton = (name: string) => screen.findByRole("button", { name });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  api.special = [{ id: 1, school_type: "자사고" }];
  api.specialTotal = 25;
  api.specialTypes = ["자사고", "과학고"];
  api.calls = [];
});

describe("SpecialHighschoolCases 분류 탭", () => {
  it("특목고 합격사례를 1쪽부터 signal 과 함께 읽는다", async () => {
    renderPage();
    await pageButton("2페이지");
    expect(api.calls).toEqual([
      {
        path: "board/special-highschool-cases",
        options: {
          searchParams: { page: 1 },
          signal: expect.any(AbortSignal),
        },
      },
    ]);
  });

  it("쪽 번호는 주소에 두고, 사례가 뒤쪽에만 있는 탭도 보인다", async () => {
    renderPage();
    fireEvent.click(await pageButton("다음 페이지"));
    await vi.waitFor(() => expect(lastQuery()).toEqual({ page: 2 }));
    expect(search).toBe("?page=2");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "전체",
      "자사고",
      "과학고",
    ]);
  });

  it("탭을 고르면 한 번에 1쪽으로 가고 서버에 유형을 보낸다", async () => {
    renderPage("/special?page=2");
    fireEvent.click(await screen.findByRole("tab", { name: "과학고" }));
    await vi.waitFor(() =>
      expect(lastQuery()).toEqual({ page: 1, type: "과학고" }),
    );
    expect(search).toBe("?type=과학고");
  });

  it("주소의 page 와 type 이 잘못되면 전체 1쪽을 읽는다", async () => {
    renderPage("/special?page=3abc&type=x");
    await pageButton("2페이지");
    expect(lastQuery()).toEqual({ page: 1 });
  });

  it.each([
    ["/special?page=9", ""],
    ["/special?type=외고&page=9", "?type=외고"],
  ])("끝을 지난 쪽 %s 는 1쪽으로 옮긴다", async (url, expected) => {
    api.special = [];
    api.specialTypes = ["외고"];
    renderPage(url);
    await vi.waitFor(() => expect(search).toBe(expected));
  });

  it("사례가 없는 유형의 주소는 전체 1쪽으로 옮긴다", async () => {
    renderPage("/special?type=영재고&page=2");
    await vi.waitFor(() => expect(search).toBe(""));
    await vi.waitFor(() => expect(lastQuery()).toEqual({ page: 1 }));
  });

  it("모바일에서 탭 글자가 세로로 쪼개지지 않도록 한 줄 유지와 작은 글자를 쓴다", async () => {
    renderPage();
    const tabs = await screen.findAllByRole("tab");
    await vi.waitFor(() =>
      expect(screen.getAllByRole("tab").length).toBeGreaterThan(1),
    );
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("whitespace-nowrap", "text-lg", "sm:text-2xl");
    }
    expect(tabs.length).toBeGreaterThan(0);
  });

  it("탭 목록이 가로 스크롤 가능하고 스크롤바를 숨긴다", async () => {
    renderPage();
    await vi.waitFor(() =>
      expect(screen.getAllByRole("tab").length).toBeGreaterThan(1),
    );
    const tablist = screen.getByRole("tablist");
    expect(tablist).toHaveClass("overflow-x-auto", "gap-3", "sm:gap-4");
    expect(tablist.className).toContain("[scrollbar-width:none]");
  });
});
