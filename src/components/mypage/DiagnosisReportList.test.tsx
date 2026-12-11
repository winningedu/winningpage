import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import DiagnosisReportList from "@/components/mypage/DiagnosisReportList";
import type { DiagnosisReportListItem } from "@/lib/diagnosisReportQueries";

afterEach(cleanup);

describe("DiagnosisReportList 좁은 화면", () => {
  it("회차 문구와 리포트 보기 링크 문구가 break-keep 을 쓴다", () => {
    const reports = [
      { attempt_id: "a1", diagnosed_at: "2026-12-01T00:00:00Z" },
    ] as DiagnosisReportListItem[];
    render(
      <MemoryRouter>
        <DiagnosisReportList
          reports={reports}
          reportHref={(id) => `/r/${id}`}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/1회차 학습진단/)).toHaveClass("break-keep");
    expect(screen.getByText(/리포트 보기/)).toHaveClass("break-keep");
  });
});
