// /checkout 디스패처. 학생이 ?order= 로 오면 학생 결제 화면, 주문 없이 오면 결제 요청 화면, 학부모는 결제 화면이다.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  kind: "student" as "student" | "parent",
  get: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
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
  default: ({
    orderId,
    payerIsParent,
  }: {
    orderId: string;
    payerIsParent?: boolean;
  }) => (
    <p>
      학생 결제 {orderId}
      {payerIsParent ? " 학부모 결제자" : ""}
    </p>
  ),
}));
vi.mock("@/pages/checkout/StudentEnrollmentRequest", () => ({
  default: () => <p>학생 결제 요청</p>,
}));
vi.mock("@/pages/checkout/ParentCheckout", () => ({
  default: () => <p>학부모 결제</p>,
}));

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import Checkout from "@/pages/Checkout";

function orderOf(approvalMethod: string, studentProfileId: string) {
  return {
    order: {
      id: "o1",
      status: "pending",
      approval_status: "approved",
      approval_method: approvalMethod,
      order_name: "진단 1회",
      list_amount: 30000,
      discount_amount: 0,
      amount: 30000,
      student_profile_id: studentProfileId,
      requested_at: "2026-12-11T01:00:00Z",
      responded_at:
        approvalMethod === "self"
          ? "2026-12-11T01:00:00Z"
          : "2026-12-11T02:00:00Z",
    },
    items: [],
    coupon_discount_amount: 0,
  };
}

function renderAt(entry: string) {
  render(
    <QueryTestProvider>
      <MemoryRouter initialEntries={[entry]}>
        <Checkout />
      </MemoryRouter>
    </QueryTestProvider>,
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

  it("학부모는 ?order= 가 있어도 학부모 결제 화면이다", async () => {
    mocks.kind = "parent";
    mocks.get.mockResolvedValue(orderOf("parent_pays", "child-1"));
    renderAt("/checkout?order=o1");

    expect(await screen.findByText("학부모 결제")).toBeInTheDocument();
  });

  it("학부모 본인 몫 주문(self)은 학부모를 결제자로 한 결제 화면이다", async () => {
    mocks.kind = "parent";
    mocks.get.mockResolvedValue(orderOf("self", "u1"));
    renderAt("/checkout?order=o1");

    expect(
      await screen.findByText("학생 결제 o1 학부모 결제자"),
    ).toBeInTheDocument();
  });

  it("자녀가 만든 본인 주문(self)은 학부모 결제 화면에 맡긴다", async () => {
    mocks.kind = "parent";
    mocks.get.mockResolvedValue(orderOf("self", "child-1"));
    renderAt("/checkout?order=o1");

    expect(await screen.findByText("학부모 결제")).toBeInTheDocument();
  });
});
