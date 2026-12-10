// 학부모 결제 내역 탭: 자녀가 보낸 결제 요청 목록과 자녀 이름을 /api/mypage/* 로 읽는다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // api.get(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
  json:
    (fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await fn(...args)),
    }),
  get: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: false }, company: {} },
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "parent-1" }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.json((...args) => mocks.get(...args)) },
}));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
}));

import { ApiError } from "@/lib/http/client";
import ParentPaymentsTab from "./ParentPaymentsTab";

const PENDING = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  status: "pending",
  approval_status: "requested",
  approval_method: "parent_pays",
  student_profile_id: "s1",
  created_at: "2026-11-02T00:00:00Z",
  order_items: [],
  list_amount: 1000,
  discount_amount: 0,
  coupon_redemptions: [],
  student_can_pay_alone: true,
};

const CHILDREN = {
  items: [
    {
      link_id: "l1",
      student_profile_id: "s1",
      link_status: "approved",
      linked_at: null,
      student_name: "김자녀",
      school_type: null,
      school_name: null,
      services: [],
    },
  ],
};

function renderTab(orders: Record<string, unknown>[] = [], loadError = false) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <ParentPaymentsTab orders={orders as never} loadError={loadError} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/pending-orders") return { items: [PENDING] };
    if (path === "mypage/children") return CHILDREN;
    throw new Error(`unexpected ${path}`);
  });
});

describe("ParentPaymentsTab 결제 요청 목록", () => {
  it("결제 요청을 서버 경로로 읽고 자녀 이름을 상품 앞에 붙인다", async () => {
    renderTab();

    // 이름과 상품 사이 구분자는 가운뎃점(U+00B7)이다.
    expect(await screen.findByText(/김자녀 \u00b7 /)).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/pending-orders",
      expect.anything(),
    );
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/children",
      expect.anything(),
    );
  });

  it("자녀 목록을 못 읽어도 결제 요청은 이름 없이 보여준다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders") return { items: [PENDING] };
      throw new ApiError({ status: 500, code: "X", detail: "boom" });
    });
    renderTab();

    expect(await screen.findByText(/위닝 목표관리/)).toBeInTheDocument();
    expect(screen.queryByText(/김자녀/)).not.toBeInTheDocument();
  });

  it("결제 요청을 못 읽으면 빈 내역 안내를 보여준다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/children") return CHILDREN;
      throw new ApiError({ status: 500, code: "X", detail: "boom" });
    });
    renderTab();

    expect(
      await screen.findByText("결제 내역이 없습니다."),
    ).toBeInTheDocument();
  });
});

describe("ParentPaymentsTab 읽기 실패", () => {
  it("결제 내역을 못 읽으면 빈 내역 안내 대신 오류 안내를 보여준다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/children") return CHILDREN;
      return { items: [] };
    });
    renderTab([], true);

    expect(
      await screen.findByText(
        "결제 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("결제 내역이 없습니다.")).not.toBeInTheDocument();
  });
});

// 동의만 한 주문. 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가), (라):
// 학부모 결제 내역은 동의 뒤 "동의함(학생 결제 대기)", 학생이 결제하면 "학생 결제 완료"다.
describe("ParentPaymentsTab 동의만 한 주문", () => {
  it("동의한 주문은 동의함(학생 결제 대기) 배지다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders")
        return {
          items: [
            {
              ...PENDING,
              approval_status: "approved",
              approval_method: "consent_only",
            },
          ],
        };
      if (path === "mypage/children") return CHILDREN;
      throw new Error(`unexpected ${path}`);
    });
    renderTab();

    expect(
      await screen.findByText("동의함(학생 결제 대기)"),
    ).toBeInTheDocument();
  });

  it("학생이 결제한 주문은 학생 결제 완료 배지다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders") return { items: [] };
      if (path === "mypage/children") return CHILDREN;
      throw new Error(`unexpected ${path}`);
    });
    renderTab([
      {
        ...PENDING,
        status: "paid",
        status_word: "결제 완료",
        paid_at: "2026-12-07T01:00:00Z",
        approval_status: "approved",
        approval_method: "consent_only",
      },
    ]);

    expect(await screen.findByText("학생 결제 완료")).toBeInTheDocument();
  });
});

// 자녀가 본인 결제할 수 없는 요청은 pending-orders 의 student_can_pay_alone 이 모달까지 전달되어 동의 버튼이 없다.
describe("ParentPaymentsTab 본인 결제 불가 자녀", () => {
  it("student_can_pay_alone 이 거짓이면 요청 확인 모달에 동의 버튼이 없다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders")
        return { items: [{ ...PENDING, student_can_pay_alone: false }] };
      if (path === "mypage/children") return CHILDREN;
      throw new Error(`unexpected ${path}`);
    });
    renderTab();

    fireEvent.click(await screen.findByText(/위닝 목표관리/));

    expect(await screen.findByText(/생년월일/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "동의" }),
    ).not.toBeInTheDocument();
  });
});

// 학생이 결제한 가상계좌 주문에서 학생 명의 계좌가 없다고 표시한 환불 요청은 목록에서 알아볼 수 있다.
describe("ParentPaymentsTab 환불 요청 목록", () => {
  const REFUND = {
    id: 7,
    order_id: "order_9",
    order_name: "위닝 목표관리",
    amount: 900,
    gross_amount: 1000,
    status: "requested",
    approval_status: "requested",
    student_profile_id: "s1",
    created_at: "2026-11-03T00:00:00Z",
    quote: [],
    order_item_ids: null,
    terms_version: "v10",
  };

  function renderRefunds(refunds: Record<string, unknown>[]) {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders") return { items: [] };
      if (path === "mypage/children") return CHILDREN;
      throw new Error(`unexpected ${path}`);
    });
    return render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter>
          <ParentPaymentsTab orders={[]} refunds={refunds as never} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("학부모 명의 계좌로 표시한 요청에 라벨을 붙인다", async () => {
    renderRefunds([{ ...REFUND, account_parent_named: true }]);

    expect(
      await screen.findByText("위닝 목표관리 (학부모 명의 계좌)"),
    ).toBeInTheDocument();
  });

  // 닫힌 주문에 가상계좌 입금이 와서 시스템이 만든 신청(승인)은 학부모가 환불계좌를 넣어야 관리자가 처리한다(사용자 결정 2026-12-07).
  it("환불계좌가 필요한 시스템 신청은 행으로 보이고 누르면 계좌 입력 모달이 열린다", async () => {
    renderRefunds([
      {
        ...REFUND,
        status: "approved",
        approval_status: "approved",
        created_by_system: true,
        needs_refund_account: true,
      },
    ]);

    fireEvent.click(await screen.findByText("환불계좌 입력 필요"));

    expect(
      await screen.findByText("환불받을 계좌를 입력해 주세요"),
    ).toBeInTheDocument();
  });

  it("표시하지 않은 요청에는 라벨이 없다", async () => {
    renderRefunds([{ ...REFUND, account_parent_named: false }]);

    expect(await screen.findByText("위닝 목표관리")).toBeInTheDocument();
    expect(screen.queryByText(/학부모 명의 계좌/)).not.toBeInTheDocument();
  });
});
