import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import SpecialHighschoolCases from "@/pages/special/SpecialHighschoolCases";
import { SPECIAL_HS_TABS } from "@/pages/special/specialHighschoolData";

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
  calls: [] as { path: string; options: unknown }[],
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/board/admissionApi.testkit")).admissionApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    api,
  ),
);

function renderPage() {
  render(<SpecialHighschoolCases />, { wrapper: QueryTestProvider });
}

beforeEach(() => {
  api.special = SPECIAL_HS_TABS.map((item, index) => ({
    id: index,
    school_type: item.key,
  }));
  api.calls = [];
});

describe("SpecialHighschoolCases 분류 탭", () => {
  it("특목고 합격사례를 signal 과 함께 읽는다", async () => {
    renderPage();
    await vi.waitFor(() =>
      expect(screen.getAllByRole("tab").length).toBeGreaterThan(1),
    );
    expect(api.calls).toEqual([
      {
        path: "board/special-highschool-cases",
        options: { signal: expect.any(AbortSignal) },
      },
    ]);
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
