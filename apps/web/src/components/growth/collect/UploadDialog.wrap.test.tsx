import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UploadDialog } from "@/components/growth/collect/UploadDialog";
import type { UploadDeps } from "@/components/growth/collect/uploadFlow";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const target = {
  title: "고1 1학기",
  gradeLabel: "고1",
  semester: 1,
  uploadsLeft: 5,
} as const;

function renderDialog(deps?: UploadDeps) {
  return render(
    <UploadDialog
      target={target}
      {...(deps ? { deps } : {})}
      onClose={vi.fn()}
      onSettled={vi.fn()}
      onBusyChange={vi.fn()}
    />,
  );
}

function pickFile(name: string) {
  const input = screen.getByLabelText("올릴 파일 선택");
  const file = new File(["x"], name, { type: "text/plain" });
  fireEvent.change(input, { target: { files: [file] } });
}

async function submit() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "올리기" }));
}

describe("UploadDialog 긴 문구 줄바꿈", () => {
  it("고른 파일 이름이 break-all 이다", () => {
    renderDialog();
    pickFile(`${LONG}.txt`);

    expect(screen.getByText(`${LONG}.txt`)).toHaveClass("break-all");
  });

  it("추출한 주제가 break-words 다", async () => {
    renderDialog({
      requestUploadUrl: async () => ({
        kind: "ok",
        data: { signedUrl: "https://x", uploadId: "u1" },
      }),
      uploadToStorage: async () => ({ error: null }),
      extract: async () => ({
        kind: "ok",
        data: { status: "done", extracted: { topic: LONG } },
      }),
    } as unknown as UploadDeps);
    pickFile("a.txt");
    await submit();

    expect(await screen.findByText(`주제를 뽑았어요: ${LONG}`)).toHaveClass(
      "break-words",
    );
  });

  it("서버 실패 문구가 break-words 다", async () => {
    renderDialog({
      requestUploadUrl: async () => ({
        kind: "error",
        code: "X",
        message: LONG,
      }),
      uploadToStorage: async () => ({ error: null }),
      extract: async () => ({ kind: "ok", data: {} }),
    } as unknown as UploadDeps);
    pickFile("a.txt");
    await submit();

    expect(await screen.findByRole("alert")).toHaveClass("break-words");
  });
});

describe("UploadDialog 생활기록부 안내", () => {
  it("원문은 받지 않는다고 알린다", () => {
    renderDialog();

    expect(
      screen.getByText("생활기록부 원문은 받지 않아요."),
    ).toBeInTheDocument();
  });
});
