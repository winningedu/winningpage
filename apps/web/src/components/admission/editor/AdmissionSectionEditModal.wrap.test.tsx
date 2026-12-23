import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdmissionSectionEditModal from "@/components/admission/editor/AdmissionSectionEditModal";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("AdmissionSectionEditModal 긴 문구 줄바꿈", () => {
  it("대학명 줄과 섹션 제목이 줄바꿈된다", () => {
    render(
      <AdmissionSectionEditModal
        open
        universityName={`대학${LONG}`}
        sectionLabel={`섹션${LONG}`}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    const line = screen.getByText(`대학${LONG}`).closest("p");
    expect(line).toHaveClass("min-w-0", "break-words");
    expect(screen.getByText(`섹션${LONG}`)).toHaveClass("break-words");
  });
});
