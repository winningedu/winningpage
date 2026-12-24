// Parent view: same version branching as the self route, plus the child gate.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { scoreDiagnosisV3 } from "@winning/core/diagnosis-v3/index.js";
import {
  CALC_EXAMPLE_CONTEXT,
  validAnswers,
} from "@winning/core/diagnosis-v3/testFixtures.js";
import { SCHEMA_VERSION } from "@winning/core/diagnosis-v3/version.js";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { buildReport } from "@/lib/diagnosisReport";
import { makeInput } from "@/lib/diagnosisScoringTestFixtures";
import ChildDiagnosisReport from "@/pages/mypage/ChildDiagnosisReport";

const { fetchDiagnosisReport } = vi.hoisted(() => ({
  fetchDiagnosisReport: vi.fn(),
}));
vi.mock("@/lib/diagnosisReportQueries", () => ({ fetchDiagnosisReport }));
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

function renderRoute() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/c/s1/r/a1"]}>
        <Routes>
          <Route
            path="/c/:studentId/r/:attemptId"
            element={<ChildDiagnosisReport />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ChildDiagnosisReport", () => {
  it("renders the v3 report with all 16 numbered pages for a v3 row", async () => {
    fetchDiagnosisReport.mockResolvedValue({
      attempt_id: "a1",
      profile_id: "s1",
      schema_version: SCHEMA_VERSION,
      diagnosed_at: "2026-11-10T03:00:00.000Z",
      snapshot: {},
      // A real engine document read back from jsonb: the report parses the stored payload.
      payload: JSON.parse(
        JSON.stringify(
          scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT),
        ),
      ),
    });
    const { container } = renderRoute();
    await waitFor(() =>
      expect(fetchDiagnosisReport).toHaveBeenCalledWith(
        "a1",
        expect.any(AbortSignal),
      ),
    );

    await waitFor(() =>
      expect(container.querySelectorAll(".fd-report-sheet")).toHaveLength(18),
    );
    expect(screen.getAllByText("16 / 16").length).toBeGreaterThan(0);
  });

  it("keeps the legacy view for a row of an older schema version", async () => {
    const input = makeInput();
    fetchDiagnosisReport.mockResolvedValue({
      attempt_id: "a1",
      profile_id: "s1",
      schema_version: "2026-10-v2",
      diagnosed_at: "2026-10-08T03:00:00.000Z",
      snapshot: input,
      payload: buildReport(input),
    });
    renderRoute();

    await screen.findByLabelText(/리포트 표지/);
    expect(screen.queryByText("1 / 16")).toBeNull();
  });
});
