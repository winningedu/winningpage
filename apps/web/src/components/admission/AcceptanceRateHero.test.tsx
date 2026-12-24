import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/components/CountUpNumber", () => ({ default: () => null }));

import AcceptanceRateHero from "@/components/admission/AcceptanceRateHero";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

function renderHero(props: Parameters<typeof AcceptanceRateHero>[0] = {}) {
  render(<AcceptanceRateHero {...props} />, { wrapper: QueryTestProvider });
}

const paths = () => api.calls.map((call) => call.path);

beforeEach(() => {
  api.rates = [
    { year: 2025, rate: 80 },
    { year: 2026, rate: 90 },
  ];
  api.logos = [
    {
      id: "l1",
      name: "가대학",
      logo_url: "/a.png",
      display_height_rem: 2,
      opacity: 1,
      sort_order: 1,
    },
  ];
  api.calls = [];
});

describe("AcceptanceRateHero", () => {
  it("합격률은 scope 와 signal 과 함께 읽고 로고도 그린다", async () => {
    renderHero({ scope: "special-highschool" });
    expect(await screen.findByText("2개년 평균")).toBeInTheDocument();
    expect(await screen.findByAltText("가대학")).toBeInTheDocument();
    const rates = api.calls.find(
      (call) => call.path === "board/acceptance-rates",
    );
    expect(rates?.options).toEqual({
      searchParams: { scope: "special-highschool" },
      signal: expect.any(AbortSignal),
    });
  });

  it("showRates 가 꺼지면 합격률을, showLogos 가 꺼지면 로고를 읽지 않는다", async () => {
    renderHero({ showRates: false });
    await screen.findByAltText("가대학");
    expect(paths()).toEqual(["board/admission-case-logos"]);
  });

  it("정적 문구 모드는 합격률을 읽지 않고 문구를 보인다", async () => {
    renderHero({ headlineOverride: "합격생 선배들의 선택", showLogos: false });
    expect(await screen.findByText("합격생 선배들의 선택")).toBeInTheDocument();
    expect(paths()).toEqual([]);
  });

  it("합격률과 로고가 모두 비면 아무것도 그리지 않는다", async () => {
    api.rates = [];
    api.logos = [];
    renderHero();
    await vi.waitFor(() => expect(paths()).toHaveLength(2));
    expect(screen.queryByText(/개년 평균/)).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
