import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { fetchReportMock } = vi.hoisted(() => ({ fetchReportMock: vi.fn() }));

vi.mock("@/lib/goalApi", () => ({ fetchGoalReport: fetchReportMock }));
vi.mock("@/components/goal/report/DirectionReportBody", () => ({
  default: (props: {
    tab: string;
    onTabChange: (tab: string) => void;
    report: { activePeriod?: string };
  }) => (
    <div>
      <span data-testid="body">
        {props.tab}:{props.report.activePeriod}
      </span>
      <button type="button" onClick={() => props.onTabChange("jeongsi")}>
        tab-jeongsi
      </button>
    </div>
  ),
}));

import DirectionReport from "@/pages/goal/DirectionReport";

function Probe() {
  const location = useLocation();
  return <div data-testid="search">{location.search}</div>;
}

function renderAt(url: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <DirectionReport />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DirectionReport 조회", () => {
  beforeEach(() => {
    fetchReportMock.mockImplementation(
      async (_type: string, reportId: string | undefined, tab: string) => ({
        kind: "success",
        report: { activePeriod: reportId ?? `${tab}-latest`, periodChips: [] },
      }),
    );
  });
  afterEach(() => {
    cleanup();
    fetchReportMock.mockReset();
  });

  it("서버가 고른 기본 리포트를 URL의 reportId에 반영한다", async () => {
    renderAt("/goal/direction");
    await vi.waitFor(() =>
      expect(screen.getByTestId("body")).toHaveTextContent(
        "naesin:naesin-latest",
      ),
    );
    await vi.waitFor(() =>
      expect(screen.getByTestId("search")).toHaveTextContent(
        "reportId=naesin-latest",
      ),
    );
    expect(fetchReportMock).toHaveBeenCalledWith(
      "direction",
      undefined,
      "naesin",
    );
  });

  it("탭을 바꾸면 이전 탭의 reportId를 되살리지 않고 그 탭의 기본 리포트를 조회한다", async () => {
    renderAt("/goal/direction?tab=naesin&reportId=r1");
    fireEvent.click(await screen.findByText("tab-jeongsi"));

    await vi.waitFor(() =>
      expect(screen.getByTestId("body")).toHaveTextContent(
        "jeongsi:jeongsi-latest",
      ),
    );
    await vi.waitFor(() =>
      expect(screen.getByTestId("search")).toHaveTextContent(
        "tab=jeongsi&reportId=jeongsi-latest",
      ),
    );
    expect(fetchReportMock).not.toHaveBeenCalledWith(
      "direction",
      "r1",
      "jeongsi",
    );
  });

  it("조회 중에는 불러오는 중 문구를, 실패하면 실패 문구를 보인다", async () => {
    let release: (value: unknown) => void = () => {};
    fetchReportMock.mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve)),
    );
    renderAt("/goal/direction?tab=jeongsi&reportId=r2");
    expect(
      await screen.findByText("리포트를 불러오는 중입니다…"),
    ).toBeInTheDocument();
    release({ kind: "error" });
    expect(
      await screen.findByText(/리포트를 불러오지 못했습니다/),
    ).toBeInTheDocument();
  });
});
