// 기간 선택 팝업(REV-01-1 #1, #2, #3, #5, #7).

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import PeriodPicker from "@/pages/admin/revenue/PeriodPicker";
import { dayLabel } from "@/pages/admin/revenue/periodRange";

afterEach(cleanup);

const TODAY = "2026-09-14";

function open(onConfirm = vi.fn()) {
  render(
    <PeriodPicker
      from="2026-09-01"
      to={TODAY}
      todayYmd={TODAY}
      onConfirm={onConfirm}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^기간 선택/ }));
  return onConfirm;
}

const day = (ymd: string) =>
  screen.getByRole("button", { name: dayLabel(ymd) });
const confirm = () => screen.getByRole("button", { name: "확인" });

test("기간 칸은 지금 기간을 보이고 누르면 팝업이 뜬다", () => {
  render(
    <PeriodPicker
      from="2026-09-01"
      to={TODAY}
      todayYmd={TODAY}
      onConfirm={vi.fn()}
    />,
  );
  const field = screen.getByRole("button", { name: /^기간 선택/ });
  expect(field).toHaveTextContent("2026-09-01 ~ 2026-09-14");
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.click(field);

  expect(screen.getByRole("dialog", { name: "기간 선택" })).toBeInTheDocument();
});

test("위에 오늘, 최근 7일, 최근 30일, 직접설정 탭이 있고 아래에 취소와 확인이 있다", () => {
  open();
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "오늘",
    "최근 7일",
    "최근 30일",
    "직접설정",
  ]);
  expect(screen.getByRole("button", { name: "취소" })).toBeInTheDocument();
  expect(confirm()).toBeInTheDocument();
});

test("달력은 이번 달과 앞 달을 나란히 보이고 오늘에 표시가 있으며 오늘 뒤는 고를 수 없다", () => {
  open();
  expect(screen.getByText("2026년 8월")).toBeInTheDocument();
  expect(screen.getByText("2026년 9월")).toBeInTheDocument();
  expect(day(TODAY)).toHaveAttribute("aria-current", "date");
  expect(day("2026-09-15")).toBeDisabled();
  expect(day("2026-09-13")).toBeEnabled();
  // 오늘이 든 달 뒤로는 넘기지 않는다.
  expect(screen.getByRole("button", { name: "다음 달" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
  expect(screen.getByText("2026년 7월")).toBeInTheDocument();
  expect(screen.queryByText("2026년 9월")).toBeNull();
});

test("오늘을 누르면 오늘 하루가 골라지고 확인하면 그 기간을 넘기고 닫는다", () => {
  const onConfirm = open();
  fireEvent.click(screen.getByRole("tab", { name: "오늘" }));

  expect(screen.getAllByText("26.09.14 (월)")).toHaveLength(2);
  expect(day(TODAY)).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(confirm());

  expect(onConfirm).toHaveBeenCalledWith(TODAY, TODAY);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("최근 7일을 누르면 오늘을 빼고 7일 전부터 어제까지 골라진다", () => {
  const onConfirm = open();
  fireEvent.click(screen.getByRole("tab", { name: "최근 7일" }));
  fireEvent.click(confirm());

  expect(onConfirm).toHaveBeenCalledWith("2026-09-07", "2026-09-13");
});

// REV-01-1#4.1, #4.3, REV-01#4.6
test("최근 30일을 누르면 오늘을 빼고 30일 전부터 어제까지 골라진다", () => {
  const onConfirm = open();
  fireEvent.click(screen.getByRole("tab", { name: "최근 30일" }));
  fireEvent.click(confirm());

  expect(onConfirm).toHaveBeenCalledWith("2026-08-15", "2026-09-13");
});

test("직접설정은 고르기 전 시작일, 종료일을 보이고 확인이 꺼져 있다", () => {
  open();
  fireEvent.click(screen.getByRole("tab", { name: "직접설정" }));
  fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));

  expect(screen.getByText("시작일")).toBeInTheDocument();
  expect(screen.getByText("종료일")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "다시 선택" })).toBeNull();
  expect(confirm()).toBeDisabled();
});

test("직접설정에서 시작일만 고르면 머리에 그 날짜와 종료일을 보이고 다시 선택이 생기며 확인은 꺼져 있다", () => {
  open();
  fireEvent.click(screen.getByRole("tab", { name: "직접설정" }));
  fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
  fireEvent.click(day("2026-08-01"));

  expect(screen.getByText("26.08.01 (토)")).toBeInTheDocument();
  expect(screen.getByText("종료일")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "다시 선택" })).toBeInTheDocument();
  expect(confirm()).toBeDisabled();
});

test("직접설정에서 두 날짜를 고르면 사이를 채우고 확인이 켜진다", () => {
  const onConfirm = open();
  fireEvent.click(screen.getByRole("tab", { name: "직접설정" }));
  fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
  fireEvent.click(day("2026-08-30"));
  fireEvent.click(day("2026-09-02"));

  expect(day("2026-08-31")).toHaveAttribute("data-in-range", "true");
  expect(day("2026-09-03")).not.toHaveAttribute("data-in-range");
  expect(confirm()).toBeEnabled();
  fireEvent.click(confirm());

  expect(onConfirm).toHaveBeenCalledWith("2026-08-30", "2026-09-02");
});

test("시작일보다 앞 날을 누르면 그 날이 새 시작일이다", () => {
  open();
  fireEvent.click(screen.getByRole("tab", { name: "직접설정" }));
  fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
  fireEvent.click(day("2026-09-05"));
  fireEvent.click(day("2026-09-02"));

  expect(screen.getByText("26.09.02 (수)")).toBeInTheDocument();
  expect(confirm()).toBeDisabled();
});

test("다시 선택을 누르면 고른 날짜를 지운다", () => {
  open();
  fireEvent.click(screen.getByRole("tab", { name: "직접설정" }));
  fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));
  fireEvent.click(day("2026-09-01"));
  fireEvent.click(day("2026-09-03"));
  fireEvent.click(screen.getByRole("button", { name: "다시 선택" }));

  expect(day("2026-09-01")).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText("시작일")).toBeInTheDocument();
  expect(confirm()).toBeDisabled();
});

test("취소를 누르면 기간을 바꾸지 않고 닫는다", () => {
  const onConfirm = open();
  fireEvent.click(screen.getByRole("tab", { name: "오늘" }));
  fireEvent.click(screen.getByRole("button", { name: "취소" }));

  expect(onConfirm).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: /^기간 선택/ })).toHaveTextContent(
    "2026-09-01 ~ 2026-09-14",
  );
});
