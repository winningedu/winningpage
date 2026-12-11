import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  AlertDialogContentBox,
  DialogContentBox,
} from "@/components/DialogContentBox";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { Dialog } from "@/components/ui/dialog";

describe("DialogContentBox", () => {
  it("긴 문구가 그리드 칸을 밀어내지 않게 하는 클래스와 호출부 클래스를 함께 단다", () => {
    render(
      <Dialog open>
        <DialogContentBox className="sm:max-w-md">내용</DialogContentBox>
      </Dialog>,
    );

    const content = document.querySelector('[data-slot="dialog-content"]');
    expect(content).toHaveClass("[&>*]:min-w-0", "sm:max-w-md");
  });
});

describe("AlertDialogContentBox", () => {
  it("긴 문구가 그리드 칸을 밀어내지 않게 하는 클래스와 호출부 클래스를 함께 단다", () => {
    render(
      <AlertDialog open>
        <AlertDialogContentBox className="sm:max-w-md">
          내용
        </AlertDialogContentBox>
      </AlertDialog>,
    );

    const content = document.querySelector(
      '[data-slot="alert-dialog-content"]',
    );
    expect(content).toHaveClass("[&>*]:min-w-0", "sm:max-w-md");
  });
});
