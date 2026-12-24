import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PromoteModal from "@/components/selfeval/verify/PromoteModal";
import type { PromoteForm } from "@/components/selfeval/verify/promoteDraft";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const initial: PromoteForm = {
  topic: "주제",
  concept: "",
  method: "",
  result: "",
  limitation: "",
  numbers: "",
  sources: "",
};

function renderModal(props: { planItemTitle: string | null; message: string }) {
  return render(
    <PromoteModal
      open
      busy={false}
      initial={initial}
      planItemTitle={props.planItemTitle}
      mandatoryFixes={[{ key: "cliche", message: props.message }]}
      onClose={vi.fn()}
      onSubmit={vi.fn()}
    />,
  );
}

describe("PromoteModal 긴 문구 줄바꿈", () => {
  it("필수 수정 문구 li 가 break-words 다", () => {
    renderModal({ planItemTitle: null, message: LONG });

    expect(screen.getByText(LONG)).toHaveClass("break-words");
  });

  it("성장설계 과제 제목이 든 라벨이 break-words 다", () => {
    renderModal({ planItemTitle: LONG, message: "m" });

    expect(screen.getByLabelText(new RegExp(LONG))).toBeInTheDocument();
    expect(screen.getByRole("checkbox").closest("label")).toHaveClass(
      "break-words",
    );
  });
});
