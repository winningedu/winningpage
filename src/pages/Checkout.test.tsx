// /checkout 디스패처. 학생이 ?order= 로 오면 학생 결제 화면, 주문 없이 오면 결제 요청 화면, 학부모는 결제 화면이다.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  kind: "student" as "student" | "parent",
}));

vi.mock("@/hooks/useMemberType", () => ({
  useMemberType: () => ({
    loading: false,
    userId: "u1",
    memberType: mocks.kind,
    kind: mocks.kind,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/pages/checkout/StudentCheckout", () => ({
  default: ({ orderId }: { orderId: string }) => <p>학생 결제 {orderId}</p>,
}));
vi.mock("@/pages/checkout/StudentEnrollmentRequest", () => ({
  default: () => <p>학생 결제 요청</p>,
}));
vi.mock("@/pages/checkout/ParentCheckout", () => ({
  default: () => <p>학부모 결제</p>,
}));

import Checkout from "@/pages/Checkout";

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Checkout />
    </MemoryRouter>,
  );
}

describe("Checkout 디스패처", () => {
  it("학생이 ?order= 로 오면 학생 결제 화면이다", () => {
    mocks.kind = "student";
    renderAt("/checkout?order=o1");

    expect(screen.getByText("학생 결제 o1")).toBeInTheDocument();
  });

  it("학생이 주문 없이 오면 결제 요청 화면이다", () => {
    mocks.kind = "student";
    renderAt("/checkout");

    expect(screen.getByText("학생 결제 요청")).toBeInTheDocument();
  });

  it("학부모는 ?order= 가 있어도 학부모 결제 화면이다", () => {
    mocks.kind = "parent";
    renderAt("/checkout?order=o1");

    expect(screen.getByText("학부모 결제")).toBeInTheDocument();
  });
});
