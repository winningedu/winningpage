import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/lib/queryClient";

const { fetchReportMock } = vi.hoisted(() => ({ fetchReportMock: vi.fn() }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "student1" }),
}));
vi.mock("@/lib/goalApi", () => ({
  fetchGoalReport: fetchReportMock,
  fetchGoalStudent: vi.fn(async () => ({ kind: "not-onboarded" })),
}));
vi.mock("@/components/goal/report/GrowthReportBody", () => ({
  default: (props: { activePeriod: string }) => (
    <span data-testid="body">{props.activePeriod}</span>
  ),
}));

import GrowthReport from "@/pages/goal/GrowthReport";

function renderAt(url: string) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <GrowthReport />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const REPORT = {
  kind: "success",
  report: { activePeriod: "2026-11-09", periodOptions: [] },
};

beforeEach(() => {
  queryClient.clear();
  fetchReportMock.mockResolvedValue(REPORT);
});
afterEach(() => {
  cleanup();
  fetchReportMock.mockReset();
});

describe("GrowthReport 조회 상태", () => {
  it("조회가 실패하면 실패 문구를 보인다", async () => {
    fetchReportMock.mockResolvedValue({ kind: "error" });
    renderAt("/goal/report?period=weekly&at=2026-11-09");
    expect(
      await screen.findByText(/리포트를 불러오지 못했습니다/),
    ).toBeInTheDocument();
  });

  it("합격 기준 데이터가 준비 전이면 안내 문구를 보인다", async () => {
    fetchReportMock.mockResolvedValue({ kind: "awaiting-cuts" });
    renderAt("/goal/report?period=weekly&at=2026-11-09");
    expect(
      await screen.findByText(/합격 기준 데이터를 준비 중입니다/),
    ).toBeInTheDocument();
  });

  it("창에 다시 초점이 와도 같은 리포트를 다시 조회하지 않는다", async () => {
    renderAt("/goal/report?period=weekly&at=2026-11-09");
    await screen.findByTestId("body");

    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchReportMock).toHaveBeenCalledTimes(1);
  });

  it("화면에 다시 들어오면 캐시를 쓰지 않고 불러오는 중부터 보인다", async () => {
    const first = renderAt("/goal/report?period=weekly&at=2026-11-09");
    await screen.findByTestId("body");
    first.unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));

    fetchReportMock.mockImplementationOnce(() => new Promise(() => {}));
    renderAt("/goal/report?period=weekly&at=2026-11-09");
    expect(
      await screen.findByText("리포트를 불러오는 중입니다…"),
    ).toBeInTheDocument();
    expect(fetchReportMock).toHaveBeenCalledTimes(2);
  });

  it("조회 결과를 주기와 기간 키로 나눈 쿼리 키로 보관한다", async () => {
    renderAt("/goal/report?period=weekly&at=2026-11-09");
    await screen.findByTestId("body");
    expect(
      queryClient.getQueryData(["goal", "report", "weekly", "2026-11-09"]),
    ).toEqual(REPORT);
  });
});
