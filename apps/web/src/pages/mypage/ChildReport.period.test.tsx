// 학부모 자녀 리포트의 기간 선택 배선. 드롭다운에서 고른 기간이 `at` 쿼리로 올라가
// studentId와 함께 다시 조회되는지, 탭을 바꾸면 `at`이 버려지는지 본다. 본문 렌더는
// GrowthReportBody 테스트가 맡으므로 여기서는 얇은 대역으로 바꾼다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { fetchReportMock, getMock } = vi.hoisted(() => ({
  fetchReportMock: vi.fn(),
  getMock: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await getMock(...args)),
    }),
  },
}));
vi.mock("@/lib/goalApi", () => ({ fetchGoalReport: fetchReportMock }));
vi.mock("@/components/goal/report/GrowthReportBody", () => ({
  default: (props: {
    onPeriodChange: (p: "weekly" | "monthly") => void;
    onPeriodKeyChange: (key: string) => void;
    activePeriod: string;
  }) => (
    <div>
      <span data-testid="active">{props.activePeriod}</span>
      <button
        type="button"
        onClick={() => props.onPeriodKeyChange("2026-11-09")}
      >
        pick-past
      </button>
      <button type="button" onClick={() => props.onPeriodChange("monthly")}>
        tab-monthly
      </button>
    </div>
  ),
}));

import ChildReport from "@/pages/mypage/ChildReport";

function Probe() {
  const location = useLocation();
  return <div data-testid="search">{location.search}</div>;
}

function renderAt(url: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/child/:studentId" element={<ChildReport />} />
        </Routes>
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ChildReport 기간 선택", () => {
  beforeEach(() => {
    getMock.mockResolvedValue({
      items: [
        {
          link_id: "l1",
          student_profile_id: "c1",
          link_status: "approved",
          linked_at: null,
          student_name: "김민준",
          school_type: null,
          school_name: null,
          services: [],
        },
      ],
    });
    fetchReportMock.mockImplementation(async (_type: string, at?: string) => ({
      kind: "success",
      report: {
        activePeriod: at ?? "2026-11-23",
        periodOptions: [{ value: "2026-11-23", label: "이번 주" }],
      },
    }));
  });
  afterEach(() => {
    cleanup();
    fetchReportMock.mockReset();
    getMock.mockReset();
  });

  it("옵션을 고르면 at 쿼리가 바뀌고 자녀 id와 함께 그 기간으로 다시 조회한다", async () => {
    renderAt("/child/c1?period=weekly");
    fireEvent.click(await screen.findByText("pick-past"));

    expect(await screen.findByText("2026-11-09")).toBeInTheDocument();
    expect(screen.getByTestId("search")).toHaveTextContent(
      "period=weekly&at=2026-11-09",
    );
    expect(fetchReportMock).toHaveBeenLastCalledWith(
      "weekly",
      "2026-11-09",
      undefined,
      "c1",
    );
  });

  it("탭을 바꾸면 at을 버린다", async () => {
    renderAt("/child/c1?period=weekly&at=2026-11-09");
    fireEvent.click(await screen.findByText("tab-monthly"));

    expect(await screen.findByTestId("active")).toBeInTheDocument();
    expect(screen.getByTestId("search")).toHaveTextContent("?period=monthly");
    expect(screen.getByTestId("search")).not.toHaveTextContent("at=");
    expect(fetchReportMock).toHaveBeenLastCalledWith(
      "monthly",
      undefined,
      undefined,
      "c1",
    );
  });
});
