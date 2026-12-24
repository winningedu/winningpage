// 매출 대시보드의 차트, 프로그램별 비중, A4 인쇄 모양(REV-01#7.1, #7.3, #9.1, #9.4, #11.1).

import { readFileSync } from "node:fs";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test } from "vitest";
import RevenueDashboard from "@/pages/admin/revenue/RevenueDashboard";

afterEach(cleanup);

const base = {
  order_id: "o-1",
  paid_at: "2026-11-02T03:00:00Z",
  item_name: "목표관리",
  list_amount: 10000,
  discount_amount: 2000,
  paid_amount: 8000,
  refunded_amount: 0,
  net_amount: 8000,
};

const ROWS = [
  base,
  {
    ...base,
    order_id: "o-2",
    paid_at: "2026-11-04T03:00:00Z",
    refunded_amount: 3000,
    net_amount: 5000,
  },
  {
    ...base,
    order_id: "o-3",
    paid_at: "2026-11-04T05:00:00Z",
    item_name: "학습진단",
    paid_amount: 2000,
    net_amount: 2000,
  },
];

// REV-01#6.8 환불은 대장에 올라간 날로 센다.
const REFUNDS = [
  {
    order_id: "o-2",
    service_key: "goal",
    status: "completed" as const,
    refund_amount: 3000,
    processed_at: "2026-11-04T04:00:00Z",
  },
];

function renderDashboard(rows = ROWS) {
  render(
    <MemoryRouter>
      <RevenueDashboard
        rows={rows}
        refunds={REFUNDS}
        pending={{ approvalWaiting: 0, processWaiting: 0 }}
        timeZone="UTC"
        periodFrom="2026-11-01"
        periodTo="2026-11-20"
        todayYmd="2026-12-04"
      />
    </MemoryRouter>,
  );
}

const dayBar = (ymd: string) =>
  document.querySelector(`[title^="${ymd}"]`) as HTMLElement;

test("차트 카드에 날마다 매출 막대와 환불 막대를 나란히 보인다(REV-01#7.1)", () => {
  renderDashboard();

  const [sales, refund, ...rest] = [
    ...(dayBar("2026-11-04").firstElementChild?.children ?? []),
  ];

  expect(rest).toEqual([]);
  expect(sales).toHaveClass("bg-primary");
  expect(refund).toHaveClass("bg-[#e5484d]");
  expect(sales?.parentElement).toBe(refund?.parentElement);
});

test("막대는 하루에 하나씩 두고 날짜와 그 날의 금액을 툴팁으로 보인다(REV-01#7.3)", () => {
  renderDashboard();

  const bars = [...document.querySelectorAll("[title^='2026-']")];
  expect(bars.map((bar) => bar.getAttribute("title")?.slice(0, 10))).toEqual([
    "2026-11-02",
    "2026-11-04",
  ]);
  expect(dayBar("2026-11-02").title).toContain("8,000원");
  expect(dayBar("2026-11-04").title).toContain("10,000원");
  expect(dayBar("2026-11-04").title).toContain("3,000원");
});

test("프로그램마다 실 납부금액의 비율을 막대, 금액, 퍼센트로 보인다(REV-01#9.1)", () => {
  renderDashboard();

  const block = screen.getByText("프로그램별 매출 비중")
    .parentElement as HTMLElement;
  const entry = (name: string) =>
    within(block).getByText(name).closest("div")?.parentElement as HTMLElement;

  expect(entry("목표관리")).toHaveTextContent("16,000원");
  expect(entry("목표관리")).toHaveTextContent("88.9%");
  expect(entry("학습진단")).toHaveTextContent("2,000원");
  expect(entry("학습진단")).toHaveTextContent("11.1%");
  expect(
    (entry("목표관리").querySelector(".bg-primary") as HTMLElement).style.width,
  ).toBe("88.9%");
  expect(
    (entry("학습진단").querySelector(".bg-primary") as HTMLElement).style.width,
  ).toBe("11.1%");
});

test("프로그램별 매출 비중 블록이 대시보드 안에 있다(REV-01#9.4)", () => {
  renderDashboard();

  const root = document.querySelector("[data-print-root]") as HTMLElement;

  expect(within(root).getByText("프로그램별 매출 비중")).toBeInTheDocument();
});

test("정산 총괄표는 인쇄할 때 이 영역만 A4 세로 한 장으로 찍는다(REV-01#11.1)", () => {
  renderDashboard();
  const css = readFileSync(
    `${import.meta.dirname}/../../../../../../apps/web/src/index.css`,
    "utf8",
  );
  const print = css.slice(css.indexOf("@media print"));

  expect(document.querySelector("[data-print-root]")).not.toBeNull();
  // 인쇄 영역 밖은 감추고 영역은 이름 붙인 페이지로 묶는다.
  expect(print).toMatch(
    /body:has\(\[data-print-root\]\)[\s\S]*display:\s*none/,
  );
  expect(print).toMatch(/\[data-print-root\]\s*\{\s*page:\s*settlement/);
  expect(css).toMatch(/@page settlement\s*\{[^}]*size:\s*A4 portrait/);
  // "PDF 다운로드" 버튼 줄은 인쇄물에 찍지 않는다.
  expect(
    screen.getByRole("button", { name: "PDF 다운로드" }).parentElement,
  ).toHaveClass("print:hidden");
});
