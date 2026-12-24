// 학부모 결제 내역 탭: 자녀가 보낸 결제 요청 목록과 자녀 이름을 /api/mypage/* 로 읽는다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { site } from "@/config/site";

const mocks = vi.hoisted(() => ({
  // api.get(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
  json:
    (fn: (...args: unknown[]) => unknown) =>
    (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await fn(...args)),
    }),
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: {
    key: "winning",
    features: { studentEnrollment: false, checkout: true },
    company: {},
  },
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "parent-1" }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: mocks.json((...args) => mocks.get(...args)),
    post: mocks.json((...args) => mocks.post(...args)),
  },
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

import ParentPaymentsTab from "@/components/mypage/parent/ParentPaymentsTab";
import { ApiError } from "@/lib/http/client";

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

function LocationProbe() {
  return (
    <p data-testid="location">
      {useLocation().pathname + useLocation().search}
    </p>
  );
}

function renderTab(orders: Record<string, unknown>[] = [], loadError = false) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <ParentPaymentsTab orders={orders as never} loadError={loadError} />
        <LocationProbe />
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

// 학부모가 본인 몫을 직접 결제한 주문(self, 대상이 학부모 본인)은 자녀 요청이 아니라 학부모 본인 결제다.
describe("ParentPaymentsTab 학부모 본인 몫 주문", () => {
  const OWN = {
    ...PENDING,
    approval_status: "approved",
    approval_method: "self",
    student_profile_id: "parent-1",
  };

  it("결제 전 본인 주문은 자녀 요청 모달 없이 바로 결제 화면으로 간다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders") return { items: [OWN] };
      if (path === "mypage/children") return CHILDREN;
      throw new Error(`unexpected ${path}`);
    });
    renderTab();

    fireEvent.click(await screen.findByText(/위닝 목표관리/));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/checkout?order=order_1_abc",
    );
    expect(
      screen.queryByText("결제 요청을 확인해주세요"),
    ).not.toBeInTheDocument();
  });

  it("결제한 본인 가상계좌 주문의 환불은 학생 명의 계좌 선택 없이 학부모가 계좌를 넣는다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders") return { items: [] };
      if (path === "mypage/children") return CHILDREN;
      if (path === "mypage/refund-quote")
        return {
          refund_amount: 900,
          fee_amount: 100,
          gross_amount: 1000,
          policy_code: "before_start",
          scope: "order",
          coupon_restore: false,
          lines: [],
        };
      if (path === "mypage/order-items")
        return { items: [{ id: 1, product_id: null }] };
      if (path === "mypage/bundle-items") return { items: [] };
      throw new Error(`unexpected ${path}`);
    });
    renderTab([
      {
        ...OWN,
        status: "paid",
        status_word: "결제 완료",
        paid_at: "2026-12-07T01:00:00Z",
        max_refund_amount: 1000,
        virtual_account: { bank: "신한", accountNumber: "110000" },
      },
    ]);

    fireEvent.click(await screen.findByText(/위닝 목표관리/));
    fireEvent.click(await screen.findByRole("button", { name: "환불 신청" }));

    expect(await screen.findByPlaceholderText("예금주명")).toBeInTheDocument();
    expect(
      screen.queryByLabelText("학생 명의 계좌가 없어요"),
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

  it("REV-02#1: 반려한 자동 취소 신청은 행을 눌러 다시 신청한다", async () => {
    mocks.post.mockResolvedValue({ id: 8 });
    renderRefunds([
      {
        ...REFUND,
        status: "rejected",
        approval_status: "approved",
        created_by_system: true,
        can_reapply: true,
      },
    ]);

    fireEvent.click(await screen.findByText("환불 다시 신청 가능"));
    fireEvent.click(
      await screen.findByRole("button", { name: "다시 신청하기" }),
    );

    await vi.waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("mypage/refund-reapply", {
        json: { refund_request_id: 7 },
      }),
    );
  });

  it("표시하지 않은 요청에는 라벨이 없다", async () => {
    renderRefunds([{ ...REFUND, account_parent_named: false }]);

    expect(await screen.findByText("위닝 목표관리")).toBeInTheDocument();
    expect(screen.queryByText(/학부모 명의 계좌/)).not.toBeInTheDocument();
  });
});

// 정렬(소유자 결정 2026-12-10): 출처별 구역(환불계좌, 환불 요청, 결제 요청, 지난 결제)은 그대로 두고,
// 각 구역 안에서 상태 묶음 순, 같은 묶음은 신청일 최신순이다. 서버는 신청일 최신순으로만 준다.
describe("ParentPaymentsTab 정렬", () => {
  const history = (name: string, createdAt: string, extra = {}) => ({
    id: `order_${name}`,
    order_name: name,
    amount: 1000,
    status: "paid",
    status_word: "결제 완료",
    approval_status: "approved",
    approval_method: "parent_pays",
    created_at: createdAt,
    ...extra,
  });
  const positionsIn = (text: string, names: string[]) =>
    names.map((name) => text.indexOf(name));

  it("지난 결제 구역은 상태 묶음 순, 같은 묶음은 신청일 최신순이다", async () => {
    const { container } = renderTab([
      history("ended", "2026-12-05T00:00:00Z", {
        status_word: "환불 완료",
        status: "refunded",
      }),
      history("done-new", "2026-12-04T00:00:00Z"),
      history("refunding", "2026-12-03T00:00:00Z", {
        status_word: "환불 대기",
      }),
      history("done-old", "2026-11-01T00:00:00Z"),
    ]);
    await screen.findByText(/김자녀 · /);

    const [refunding, doneNew, doneOld, ended] = positionsIn(
      container.textContent ?? "",
      ["refunding", "done-new", "done-old", "ended"],
    );
    expect(refunding).toBeGreaterThan(-1);
    expect(refunding).toBeLessThan(doneNew as number);
    expect(doneNew).toBeLessThan(doneOld as number);
    expect(doneOld).toBeLessThan(ended as number);
  });

  it("결제 요청 구역도 신청일 최신순이고 지난 결제 구역보다 앞에 둔다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders")
        return {
          items: [
            {
              ...PENDING,
              id: "order_p_old",
              order_name: "pending-old",
              created_at: "2026-10-01T00:00:00Z",
            },
            {
              ...PENDING,
              id: "order_p_new",
              order_name: "pending-new",
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
        };
      if (path === "mypage/children") return CHILDREN;
      throw new Error(`unexpected ${path}`);
    });
    const { container } = renderTab([history("done", "2026-12-04T00:00:00Z")]);
    await screen.findByText(/pending-new/);

    const [pNew, pOld, done] = positionsIn(container.textContent ?? "", [
      "pending-new",
      "pending-old",
      "done",
    ]);
    expect(pNew).toBeLessThan(pOld as number);
    expect(pOld).toBeLessThan(done as number);
  });
});

describe("ParentPaymentsTab 프리미엄 사이트(COM-019)", () => {
  beforeAll(() => {
    site.features.checkout = false;
  });
  afterAll(() => {
    site.features.checkout = true;
  });

  const OWN = {
    ...PENDING,
    approval_status: "approved",
    approval_method: "self",
    student_profile_id: "parent-1",
  };

  it("결제 전 본인 주문은 자녀 요청 모달 없이 결제 화면으로 가지 않는다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/pending-orders") return { items: [OWN] };
      if (path === "mypage/children") return CHILDREN;
      throw new Error(`unexpected ${path}`);
    });
    renderTab();

    fireEvent.click(await screen.findByText(/위닝 목표관리/));

    expect(screen.getByTestId("location")).not.toHaveTextContent("/checkout");
    expect(
      screen.queryByText("결제 요청을 확인해주세요"),
    ).not.toBeInTheDocument();
  });
});
