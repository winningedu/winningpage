// Parent view of a child's diagnosis report list: the child gate decides whether the list is read at all.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import ChildDiagnosisReports from "@/pages/mypage/ChildDiagnosisReports";

const { listDiagnosisReports } = vi.hoisted(() => ({
  listDiagnosisReports: vi.fn(),
}));
vi.mock("@/lib/diagnosisReportQueries", () => ({ listDiagnosisReports }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: () => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse({
          items: [
            {
              link_id: "l1",
              student_profile_id: "s1",
              link_status: "approved",
              linked_at: null,
              student_name: "child",
              school_type: null,
              school_name: null,
              services: [],
            },
          ],
        }),
    }),
  },
}));

function renderRoute(studentId: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/c/${studentId}/r`]}>
        <Routes>
          <Route path="/c/:studentId/r" element={<ChildDiagnosisReports />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  listDiagnosisReports.mockReset();
});

describe("ChildDiagnosisReports", () => {
  it("reads the list of an approved child with an abort signal and links each report", async () => {
    listDiagnosisReports.mockResolvedValue([
      {
        attempt_id: "a2",
        diagnosed_at: "2026-11-20T03:00:00Z",
        schema_version: "2026-11-v3",
      },
      {
        attempt_id: "a1",
        diagnosed_at: "2026-10-10T03:00:00Z",
        schema_version: "2026-08-fd2",
      },
    ]);

    renderRoute("s1");

    const links = await screen.findAllByRole("link", { name: /회차 학습진단/ });
    expect(listDiagnosisReports).toHaveBeenCalledWith(
      "s1",
      expect.any(AbortSignal),
    );
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/mypage/children/s1/report/diagnosis/a2",
      "/mypage/children/s1/report/diagnosis/a1",
    ]);
  });

  it("does not read the list for a student who is not an approved child", async () => {
    renderRoute("s2");

    expect(
      await screen.findByText("이 학생의 리포트를 볼 수 있는 권한이 없습니다."),
    ).toBeInTheDocument();
    await waitFor(() => expect(listDiagnosisReports).not.toHaveBeenCalled());
  });
});
