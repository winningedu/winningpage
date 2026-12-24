import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ToastProvider, useToast } from "@/context/ToastContext";

let toast: ReturnType<typeof useToast>;

function Grab() {
  toast = useToast();
  return null;
}

describe("공통 토스트", () => {
  it("처리 결과를 화면 아래쪽에 보여 준다(COM-015)", () => {
    render(
      <ToastProvider>
        <Grab />
      </ToastProvider>,
    );
    act(() => {
      toast.success("저장했어요");
    });
    expect(screen.getByText("저장했어요").closest("div.fixed")).toHaveClass(
      "bottom-6",
    );
  });
});
