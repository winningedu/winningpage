import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import EvaluationBody from "@/components/inquiry/evaluate/EvaluationBody";
import { REPORT_COVER_PRESETS } from "@/components/report/coverPresets";

afterEach(cleanup);

it("평가 리포트 표지의 차례는 본문이 늘 그리는 큰 제목이다", () => {
  render(
    <EvaluationBody
      compact
      evaluation={{
        id: "e1",
        revision: 1,
        createdAt: "2026-03-04T03:00:00Z",
        total: 91,
        label: "ready_with_minor_edits",
        items: [],
        coreErrors: [],
        fixFirst: [],
        mustFix: [],
        checklist: [],
        sources: [],
        placeholders: {},
      }}
    />,
  );

  // 제목 뒤 괄호의 설명은 차례에 쓰지 않는다.
  const headings = screen
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent?.replace(/ \(.*\)$/, ""));
  expect(REPORT_COVER_PRESETS.inquiryEvaluation.areas).toEqual(headings);
});
