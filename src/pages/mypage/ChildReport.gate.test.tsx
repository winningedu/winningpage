// 학부모 성장 리포트의 열람 게이트: GET /api/mypage/children 에 이 학생이 승인된 자녀로 있어야 본문을 읽는다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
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

import { ApiError } from "@/lib/http/client";
import ChildReport from "@/pages/mypage/ChildReport";

const row = (status: string, id = "c1") => ({
  link_id: "l1",
  student_profile_id: id,
  link_status: status,
  linked_at: null,
  student_name: "김민준",
  school_type: null,
  school_name: null,
  services: [],
});

function renderPage() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={["/child/c1"]}>
        <Routes>
          <Route path="/child/:studentId" element={<ChildReport />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const NO_ACCESS = "이 학생의 리포트를 볼 수 있는 권한이 없습니다.";

beforeEach(() => {
  getMock.mockReset();
  fetchReportMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(cleanup);

describe("ChildReport 열람 게이트", () => {
  it("목록에 없는 학생이면 권한 없음 안내를 보여주고 리포트를 읽지 않는다", async () => {
    getMock.mockResolvedValue({ items: [row("approved", "other")] });
    renderPage();

    expect(await screen.findByText(NO_ACCESS)).toBeInTheDocument();
    expect(fetchReportMock).not.toHaveBeenCalled();
  });

  it("승인 전(pending) 연결이면 권한 없음 안내다", async () => {
    getMock.mockResolvedValue({ items: [row("pending")] });
    renderPage();

    expect(await screen.findByText(NO_ACCESS)).toBeInTheDocument();
    expect(fetchReportMock).not.toHaveBeenCalled();
  });

  it("자녀 목록을 읽지 못해도 권한 없음 안내다", async () => {
    getMock.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderPage();

    expect(await screen.findByText(NO_ACCESS)).toBeInTheDocument();
  });

  it("서버가 not-linked 로 답하면 권한 없음 안내로 떨어진다", async () => {
    getMock.mockResolvedValue({ items: [row("approved")] });
    fetchReportMock.mockResolvedValue({ kind: "not-linked" });
    renderPage();

    expect(await screen.findByText(NO_ACCESS)).toBeInTheDocument();
  });
});
