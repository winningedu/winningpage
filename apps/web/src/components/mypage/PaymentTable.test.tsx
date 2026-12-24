import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PaymentTable from "@/components/mypage/PaymentTable";

const HEADERS = {
  id: "주문번호",
  date: "일시",
  product: "상품",
  amount: "결제 금액",
  status: "상태",
};

const ROWS = [
  {
    key: "r1",
    idText: "1786575058832_3939f472",
    dateText: "2026.12.01",
    productText: "성장설계 정기 구독",
    note: "외 1건",
    amountText: "18,000원",
  },
];

function renderTable(showAmount = true, onSelect = vi.fn()) {
  const view = render(
    <PaymentTable
      headers={HEADERS}
      rows={ROWS}
      onSelect={onSelect}
      renderStatus={() => <span>결제완료</span>}
      showAmount={showAmount}
    />,
  );
  return { ...view, onSelect };
}

describe("PaymentTable 모바일 카드", () => {
  it("모바일에서 thead 는 화면 밖으로 숨기고 colgroup 은 감춘다", () => {
    const { container } = renderTable();
    expect(container.querySelector("thead")).toHaveClass("max-md:sr-only");
    expect(container.querySelector("colgroup")).toHaveClass("max-md:hidden");
  });

  it("table, tbody, tr 이 모바일에서 block 카드로 쌓인다", () => {
    const { container } = renderTable();
    expect(container.querySelector("table")).toHaveClass("max-md:block");
    expect(container.querySelector("tbody")).toHaveClass("max-md:block");
    expect(container.querySelector("tbody tr")).toHaveClass("max-md:block");
  });

  it("각 셀이 headers 라벨을 data-label 로 갖는다", () => {
    const { container } = renderTable();
    const cells = Array.from(container.querySelectorAll("tbody td"));
    expect(cells.map((c) => c.getAttribute("data-label"))).toEqual([
      "주문번호",
      "일시",
      "상품",
      "결제 금액",
      "상태",
    ]);
    for (const cell of cells) {
      expect(cell).toHaveClass("max-md:before:content-[attr(data-label)]");
    }
  });

  it("카드에도 모든 값이 그대로 있다", () => {
    renderTable();
    expect(screen.getByText("1786575058832_3939f472")).toBeInTheDocument();
    expect(screen.getByText(/2026\.12\.01/)).toBeInTheDocument();
    expect(screen.getByText(/성장설계 정기 구독/)).toBeInTheDocument();
    expect(screen.getByText("외 1건")).toBeInTheDocument();
    expect(screen.getByText("18,000원")).toBeInTheDocument();
    expect(screen.getByText("결제완료")).toBeInTheDocument();
  });

  it("일시와 상품 셀은 말줄임 없이 줄바꿈된다", () => {
    const { container } = renderTable();
    const cells = container.querySelectorAll("tbody td");
    expect(cells[1]).not.toHaveClass("truncate");
    expect(cells[2]).not.toHaveClass("truncate");
    expect(cells[1]).toHaveClass("max-md:whitespace-normal");
    expect(cells[2]).toHaveClass("max-md:whitespace-normal");
  });

  it("showAmount=false 면 금액과 금액 라벨이 DOM 에 없다", () => {
    const { container } = renderTable(false);
    expect(screen.queryByText("18,000원")).toBeNull();
    const labels = Array.from(container.querySelectorAll("tbody td")).map((c) =>
      c.getAttribute("data-label"),
    );
    expect(labels).toEqual(["주문번호", "일시", "상품", "상태"]);
    expect(container.innerHTML).not.toContain("18,000");
  });

  it("카드 유틸리티는 md 기준이고 sm 전용 유틸리티가 남아 있지 않다", () => {
    const { container } = renderTable();
    expect(container.innerHTML).not.toMatch(/max-sm:/);
    expect(container.innerHTML).not.toMatch(/(^|[\s"])sm:/);
  });

  it("카드 값은 break-keep 과 wrap-anywhere 로 줄바꿈된다", () => {
    const { container } = renderTable();
    const cells = Array.from(container.querySelectorAll("tbody td"));
    for (const cell of cells) {
      expect(cell).toHaveClass("max-md:break-keep", "max-md:wrap-anywhere");
    }
    expect(screen.getByText(/성장설계 정기 구독/).closest("td")).toHaveClass(
      "max-md:break-keep",
      "max-md:wrap-anywhere",
    );
  });

  it("클릭과 Enter, Space 로 선택하고 tabIndex 를 유지한다", () => {
    const { container, onSelect } = renderTable();
    const row = container.querySelector("tbody tr") as HTMLElement;
    expect(row).toHaveAttribute("tabindex", "0");
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.keyDown(row, { key: " " });
    expect(onSelect).toHaveBeenCalledTimes(3);
  });
});
