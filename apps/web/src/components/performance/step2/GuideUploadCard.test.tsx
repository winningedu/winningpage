import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { STUDENT_RECORD_NAME_MESSAGE } from "@winning/shared/common/studentRecord.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import GuideUploadCard from "@/components/performance/step2/GuideUploadCard";

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:mock");
  URL.revokeObjectURL = vi.fn();
});

function fileInput(container: HTMLElement) {
  return container.querySelector('input[type="file"]') as HTMLInputElement;
}

describe("GuideUploadCard PDF", () => {
  test("파일 선택 accept에 application/pdf가 포함된다", () => {
    const { container } = render(<GuideUploadCard />);
    expect(fileInput(container).accept.split(",")).toContain("application/pdf");
  });

  test("PDF를 고르면 이미지 대신 PDF 아이콘과 파일명으로 미리보기한다", async () => {
    const { container } = render(<GuideUploadCard />);
    const pdf = new File(["%PDF-1.4"], "수행평가-안내.pdf", {
      type: "application/pdf",
    });

    fireEvent.change(fileInput(container), { target: { files: [pdf] } });

    expect(await screen.findByText("수행평가-안내.pdf")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("pdf-thumb-icon")).toBeInTheDocument(),
    );
    expect(container.querySelector("img")).toBeNull();
  });
});

describe("GuideUploadCard 생활기록부", () => {
  test("원문은 받지 않는다고 알린다", () => {
    render(<GuideUploadCard />);

    expect(
      screen.getByText("생활기록부 원문은 받지 않아요."),
    ).toBeInTheDocument();
  });

  test("원래 파일 이름이 생활기록부면 붙이지 않고 안내한다", async () => {
    const { container } = render(<GuideUploadCard />);
    const pdf = new File(["%PDF-1.4"], "생기부.pdf".normalize("NFD"), {
      type: "application/pdf",
    });

    fireEvent.change(fileInput(container), { target: { files: [pdf] } });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      STUDENT_RECORD_NAME_MESSAGE,
    );
    expect(screen.queryByTestId("pdf-thumb-icon")).toBeNull();
    expect(
      screen.getByRole("button", { name: "분석 시작하기" }),
    ).toBeDisabled();
  });
});
