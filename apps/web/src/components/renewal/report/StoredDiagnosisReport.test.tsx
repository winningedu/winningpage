// Stored v3 rows are parsed with the document schema: a payload that fails shows the
// not-found state instead of crashing the view.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { scoreDiagnosisV3 } from "@winning/core/diagnosis-v3/index.js";
import {
  CALC_EXAMPLE_CONTEXT,
  validAnswers,
} from "@winning/core/diagnosis-v3/testFixtures.js";
import { SCHEMA_VERSION } from "@winning/core/diagnosis-v3/version.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import StoredDiagnosisReport from "@/components/renewal/report/StoredDiagnosisReport";

const row = (payload: unknown) => ({
  schema_version: SCHEMA_VERSION,
  diagnosed_at: "2026-11-10T03:00:00.000Z",
  snapshot: {},
  payload,
});

const stored = () =>
  JSON.parse(
    JSON.stringify(scoreDiagnosisV3(validAnswers("H12"), CALC_EXAMPLE_CONTEXT)),
  );

describe("StoredDiagnosisReport v3 row", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("draws the pages of a valid stored document", () => {
    const { container } = render(<StoredDiagnosisReport row={row(stored())} />);
    expect(container.querySelectorAll(".fd-report-sheet").length).toBe(18);
  });

  it("shows the not-found state and logs only issue paths for a malformed payload", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const payload = stored();
    payload.pages.p1.title = 42;
    render(<StoredDiagnosisReport row={row(payload)} />);

    expect(screen.getByText("리포트를 찾을 수 없습니다.")).toBeInTheDocument();
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("pages.p1.title");
    expect(logged).not.toContain("42");
  });
});
