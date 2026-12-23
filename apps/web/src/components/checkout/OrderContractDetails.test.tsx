import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));
// 표시 시간대는 브라우저 시간대다. 테스트는 한 곳으로 고정한다.
vi.mock("@winning/core/time/zone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@winning/core/time/zone.js")>()),
  browserTimeZone: () => "Asia/Seoul", // tz-literal-ok: 테스트가 브라우저 시간대를 고정한다
}));

import OrderContractDetails from "@/components/checkout/OrderContractDetails";

const CONTRACT = {
  orderId: "o1",
  productNames: ["목표관리 1개월", "수행평가 1개월"],
  paidAmount: 25000,
  paidAt: "2026-12-07T01:00:00Z",
  usagePeriods: [
    {
      name: "목표관리",
      startsAt: "2026-12-06T15:00:00Z",
      expiresAt: "2027-01-07T15:00:00Z",
    },
  ],
  payerName: "김학부모",
  terms: { version: "Ver11", title: "결제 약관", content: "제1조 Ver11 본문" },
};

function renderBlock() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <OrderContractDetails orderId="o1" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
});

describe("OrderContractDetails", () => {
  it("계약 내용 한 블록에 상품, 금액, 결제 일시, 이용 기간, 결제자를 보인다", async () => {
    mocks.get.mockResolvedValue(CONTRACT);

    renderBlock();

    expect(
      await screen.findByText("목표관리 1개월, 수행평가 1개월"),
    ).toBeVisible();
    expect(screen.getByText("25,000원")).toBeVisible();
    // 브라우저 시간대로 바꿔 보인다.
    expect(screen.getByText("2026-12-07 10:00")).toBeVisible();
    // 만료 시각(2027-01-08 0시)은 배타 상한이라 마지막 이용일은 그 전날이다(PRD-04#10.6).
    expect(screen.getByText("2026-12-07 ~ 2027-01-07")).toBeVisible();
    expect(screen.getByText("김학부모")).toBeVisible();
    expect(mocks.get).toHaveBeenCalledWith(
      "checkout/order-contract",
      expect.objectContaining({ searchParams: { orderId: "o1" } }),
    );
  });

  it("청약철회와 환불 규정 한 줄과 동의한 결제 약관 버전 링크를 보인다", async () => {
    mocks.get.mockResolvedValue(CONTRACT);

    renderBlock();

    expect(
      await screen.findByText(
        "청약철회와 환불은 결제 약관의 환불 규정에 따라 처리됩니다.",
      ),
    ).toBeVisible();
    const link = screen.getByRole("link", { name: "결제 약관 Ver11" });
    // 최신 약관(/payment-terms)이 아니라 이 주문의 결제자가 동의한 판을 여는 화면이다.
    expect(link).toHaveAttribute("href", "/payment-terms/order/o1");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("값이 없는 칸은 그리지 않는다(지어낸 값이 없다)", async () => {
    mocks.get.mockResolvedValue({
      ...CONTRACT,
      productNames: [],
      paidAmount: null,
      paidAt: null,
      usagePeriods: [],
      payerName: null,
      terms: null,
    });

    renderBlock();

    expect(await screen.findByText("계약 내용")).toBeVisible();
    for (const label of [
      "상품",
      "결제 금액",
      "결제 일시",
      "이용 기간",
      "결제자",
      "결제 약관",
    ]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("끝이 없는 이용 권한은 시작일만 보인다", async () => {
    mocks.get.mockResolvedValue({
      ...CONTRACT,
      usagePeriods: [
        {
          name: "목표관리",
          startsAt: "2026-12-06T15:00:00Z",
          expiresAt: null,
        },
      ],
    });

    renderBlock();

    expect(await screen.findByText("2026-12-07부터")).toBeVisible();
  });

  it("서비스가 여럿이면 서비스마다 마지막 이용일을 보인다", async () => {
    mocks.get.mockResolvedValue({
      ...CONTRACT,
      usagePeriods: [
        {
          name: "목표관리",
          startsAt: "2026-12-06T15:00:00Z",
          expiresAt: "2027-01-07T15:00:00Z",
        },
        {
          name: "수행평가",
          startsAt: "2026-12-06T15:00:00Z",
          expiresAt: "2027-01-06T15:00:00Z",
        },
      ],
    });

    renderBlock();

    expect(
      await screen.findByText("목표관리 2026-12-07 ~ 2027-01-07"),
    ).toBeVisible();
    expect(screen.getByText("수행평가 2026-12-07 ~ 2027-01-06")).toBeVisible();
  });

  it("동의한 판의 본문이 저장되지 않았으면 링크 없이 버전만 보인다(최신 판으로 대신하지 않는다)", async () => {
    mocks.get.mockResolvedValue({
      ...CONTRACT,
      terms: { version: "Ver11", title: "결제 약관", content: null },
    });

    renderBlock();

    expect(await screen.findByText("결제 약관 Ver11")).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("읽지 못하면 아무것도 그리지 않는다", async () => {
    mocks.get.mockRejectedValue(new Error("down"));

    const { container } = renderBlock();

    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
