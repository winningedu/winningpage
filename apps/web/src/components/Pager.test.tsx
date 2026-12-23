import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import Pager from "@/components/Pager";

afterEach(cleanup);

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

describe("Pager", () => {
  test("한 쪽이면 아무것도 그리지 않는다", () => {
    const { container } = render(
      <Pager page={1} totalPages={1} onPageChange={() => {}} />,
    );
    expect(container.innerHTML).toBe("");
  });

  test("4,300쪽의 50쪽은 현재 쪽을 가운데 둔 10칸이다", () => {
    render(<Pager page={50} totalPages={4300} onPageChange={() => {}} />);
    const numbers = screen.getAllByRole("button", { name: /^\d+페이지$/ });
    expect(numbers.map((node) => node.textContent)).toEqual(
      Array.from({ length: 10 }, (_, i) => String(45 + i)),
    );
    expect(button("50페이지").getAttribute("aria-current")).toBe("page");
    expect(button("49페이지").hasAttribute("aria-current")).toBe(false);
    expect(screen.getByText("50 / 4,300 페이지")).toBeTruthy();
  });

  test("누른 버튼에 맞는 쪽을 넘긴다", () => {
    const onPageChange = vi.fn();
    render(<Pager page={5} totalPages={20} onPageChange={onPageChange} />);
    for (const name of [
      "첫 페이지",
      "이전 페이지",
      "7페이지",
      "다음 페이지",
      "마지막 페이지",
    ]) {
      expect(button(name).type).toBe("button");
      fireEvent.click(button(name));
    }
    expect(onPageChange.mock.calls.flat()).toEqual([1, 4, 7, 6, 20]);
  });

  test("처음과 끝에서는 그쪽 버튼이 꺼진다", () => {
    const { rerender } = render(
      <Pager page={1} totalPages={3} onPageChange={() => {}} />,
    );
    const disabled = () =>
      ["첫 페이지", "이전 페이지", "다음 페이지", "마지막 페이지"].map(
        (name) => button(name).disabled,
      );
    expect(disabled()).toEqual([true, true, false, false]);
    rerender(<Pager page={3} totalPages={3} onPageChange={() => {}} />);
    expect(disabled()).toEqual([false, false, true, true]);
  });

  test("label 로 nav 를 찾고 board 모양에는 글자 줄이 없다", () => {
    render(
      <Pager
        page={2}
        totalPages={3}
        onPageChange={() => {}}
        label="댓글 페이지 이동"
        look="board"
      />,
    );
    expect(
      screen.getByRole("navigation", { name: "댓글 페이지 이동" }),
    ).toBeTruthy();
    expect(screen.queryByText("2 / 3 페이지")).toBeNull();
  });
});
