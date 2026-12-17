// 매출 총괄 대시보드의 카드 구조, 항목별 집계 요약 표와 내보내기, 정산 총괄표 PDF 인쇄.

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, test, vi } from "vitest";

const downloadCsv = vi.hoisted(() => vi.fn());
vi.mock("@/pages/admin/shared/csvExport", () => ({ downloadCsv }));

import RevenueDashboard from "@/pages/admin/revenue/RevenueDashboard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  downloadCsv.mockReset();
});

const row = {
  order_id: "o-1",
  paid_at: "2026-11-02T03:00:00Z",
  item_name: "목표관리",
  list_amount: 10000,
  discount_amount: 2000,
  paid_amount: 8000,
  refunded_amount: 0,
  net_amount: 8000,
};

function CurrentPath() {
  return <output aria-label="현재 주소">{useLocation().pathname}</output>;
}

function renderDashboard(rows = [row], openSettlementDays?: number) {
  render(
    <MemoryRouter initialEntries={["/admin/revenue"]}>
      <RevenueDashboard
        rows={rows}
        refunds={[]}
        openSettlementDays={openSettlementDays}
        pending={{ approvalWaiting: 2, processWaiting: 0 }}
        timeZone="UTC"
        periodFrom="2026-11-01"
        periodTo="2026-11-20"
        todayYmd="2026-12-04"
      />
      <CurrentPath />
    </MemoryRouter>,
  );
}

test("KPI 타일은 작은 카드다", () => {
  renderDashboard();

  const cards = document.querySelectorAll('[data-slot="card"][data-size="sm"]');
  expect(cards.length).toBeGreaterThanOrEqual(5);
});

test("항목별 집계 요약의 머리글은 항목, 건수, 금액(원) 열 머리글이다", () => {
  renderDashboard();

  for (const name of ["항목", "건수", "금액(원)"]) {
    expect(screen.getByRole("columnheader", { name })).toHaveAttribute(
      "scope",
      "col",
    );
  }
});

test("항목별 집계 요약 엑셀 다운로드는 표의 줄을 항목, 건수, 금액 칸으로 내보낸다", () => {
  renderDashboard();

  fireEvent.click(
    screen.getByRole("button", { name: "항목별 집계 요약 엑셀 다운로드" }),
  );

  expect(downloadCsv).toHaveBeenCalledWith(
    "항목별집계요약_2026-11-01_2026-11-20.csv",
    [
      { label: "총 매출", count: 1, amount: 10000 },
      { label: "감면 적용", count: 1, amount: 2000 },
      { label: "환불 처리", count: 0, amount: 0 },
    ],
    [
      { key: "label", label: "항목" },
      { key: "count", label: "건수" },
      { key: "amount", label: "금액" },
    ],
  );
});

test("PDF 다운로드는 안내 문구와 함께 있고 누르면 인쇄 대화상자를 연다", () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  renderDashboard();

  expect(
    screen.getByText(
      '인쇄 대화상자에서 "PDF로 저장"을 선택하면 정산 총괄표가 1페이지 PDF로 저장됩니다.',
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "PDF 다운로드" }));

  expect(print).toHaveBeenCalledTimes(1);
});

test("인쇄물 머리에 위닝에듀 정산 총괄표, 기준 기간, 출력일을 찍고 화면에서는 숨긴다", () => {
  renderDashboard();

  const root = document.querySelector("[data-print-root]");
  expect(root).not.toBeNull();
  const header = within(root as HTMLElement).getByText("위닝에듀 정산 총괄표")
    .parentElement as HTMLElement;
  expect(header).toHaveClass("hidden", "print:block");
  expect(header).toHaveTextContent("기준 기간 2026-11-01 ~ 2026-11-20");
  expect(header).toHaveTextContent("출력일 2026-12-04");
  // 집계 요약 표도 인쇄 영역 안에 있다.
  expect(
    within(root as HTMLElement).getByRole("columnheader", { name: "항목" }),
  ).toBeInTheDocument();
});

test("처리 필요 항목 맨 위에 일일정산 미마감 건수를 보이고, 건수를 모르면 그 줄을 빼고 그린다", () => {
  renderDashboard([row], 3);
  const item = screen.getByText("일일정산 미마감 건").closest("div");
  expect(item).toHaveTextContent("3건");
  expect(item).toHaveTextContent("대기");
  cleanup();

  renderDashboard([row]);
  expect(screen.queryByText("일일정산 미마감 건")).toBeNull();
});

// REV-01#7.2. 범례는 파랑 "매출(원)", 빨강 "환불(원)"이다.
test("차트 범례는 파랑 매출(원)과 빨강 환불(원)이다", () => {
  renderDashboard();

  expect(screen.getByText("매출(원)").firstElementChild).toHaveClass(
    "bg-primary",
  );
  expect(screen.getByText("환불(원)").firstElementChild).toHaveClass(
    "bg-[#e5484d]",
  );
});

// REV-01#8.1.
test("처리 필요 항목의 환불 두 줄은 정본의 이름으로 보인다", () => {
  renderDashboard();

  expect(screen.getByText("환불 승인/검토 대기")).toBeInTheDocument();
  expect(screen.getByText("환불처리 대기 (승인/현금)")).toBeInTheDocument();
});

// REV-01#8.3. 0건이면 완료, 1건 이상이면 대기다.
test("처리 필요 항목은 0건이면 완료, 1건 이상이면 대기로 보인다", () => {
  renderDashboard();

  const waiting = screen.getByText("환불 승인/검토 대기").closest("div");
  expect(waiting).toHaveTextContent("2건");
  expect(waiting).toHaveTextContent("대기");
  const done = screen.getByText("환불처리 대기 (승인/현금)").closest("div");
  expect(done).toHaveTextContent("완료");
  expect(done).not.toHaveTextContent("없음");
});

// REV-01#8.2. 결재를 두지 않아(REV-05#4) 검토중이 없으므로 매출조정/매출취소 검토중은 늘 0건(완료)이다.
test("처리 필요 항목에 매출조정/매출취소 검토중이 0건 완료로 보이고 이동은 매출조정/매출취소 화면으로 간다", () => {
  renderDashboard();

  const item = screen
    .getByText("매출조정/매출취소 검토중")
    .closest("div") as HTMLElement;
  expect(item).toHaveTextContent("완료");
  fireEvent.click(within(item).getByRole("button", { name: "이동" }));

  expect(screen.getByLabelText("현재 주소")).toHaveTextContent(
    "/admin/salesAdjust",
  );
});

// REV-01#8.5. 환불처리 대기 건의 "환불처리" 버튼은 환불 신청 내역에 있다(REV-02#6).
test.each([
  ["일일정산 미마감 건", "/admin/dailySettlement"],
  ["환불 승인/검토 대기", "/admin/refundRequests"],
  ["환불처리 대기 (승인/현금)", "/admin/refundRequests"],
])("%s 항목의 이동 버튼을 누르면 %s 화면으로 간다", (title, path) => {
  renderDashboard([row], 3);

  const item = screen.getByText(title).closest("div") as HTMLElement;
  const move = within(item).getByRole("button", { name: "이동" });
  expect(move).toHaveClass("print:hidden");
  fireEvent.click(move);

  expect(screen.getByLabelText("현재 주소")).toHaveTextContent(path);
});

test("대시보드 칸 제목은 h3 제목이다", () => {
  renderDashboard();

  for (const name of [
    /^일별 매출/,
    "처리 필요 항목",
    "프로그램별 매출 비중",
    "항목별 집계 요약",
  ]) {
    expect(screen.getByRole("heading", { level: 3, name })).toBeInTheDocument();
  }
});
