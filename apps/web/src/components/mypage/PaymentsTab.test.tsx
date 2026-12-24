// 학생 신청 내역 탭: 신청 상세 모달의 신청자, 결제자 이름을 /api/mypage/* 로 읽는다.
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
  useAuth: () => ({ userId: "student-1" }),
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

import PaymentsTab from "@/components/mypage/PaymentsTab";
import { ApiError } from "@/lib/http/client";

const PROFILE = {
  id: "student-1",
  name: "김학생",
  email: null,
  phone: null,
  guardian_phone: null,
  region: null,
  school_type: null,
  school_name: null,
  member_type: "student",
  role: "user",
  birth_date: null,
  gender: null,
  time_zone: "Asia/Seoul",
  marketing_agreed: null,
  ads_agreed: null,
};

const PARENTS = {
  items: [
    {
      link_id: "l1",
      link_status: "approved",
      linked_at: "2026-11-01T00:00:00Z",
      parent_name: "김학부모",
    },
  ],
};

const ORDER = {
  id: "order_1_abc",
  order_name: "위닝 목표관리",
  amount: 1000,
  created_at: "2026-11-02T00:00:00Z",
  status: "pending",
  approval_status: "requested",
};

function LocationProbe() {
  const location = useLocation();
  return (
    <p data-testid="location">{`${location.pathname}${location.search}`}</p>
  );
}

function renderTab(
  orders: Record<string, unknown>[] = [ORDER],
  loadError = false,
  refunds: Record<string, unknown>[] = [],
) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <PaymentsTab
          orders={orders as never}
          refunds={refunds as never}
          loadError={loadError}
        />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/profile") return PROFILE;
    if (path === "mypage/student-parent") return PARENTS;
    throw new Error(`unexpected ${path}`);
  });
});

// 학부모가 결제한 주문이다. 결제자 행은 승인된 결제가 있을 때만 값을 보인다.
const PARENT_PAID_ORDER = {
  ...ORDER,
  status: "paid",
  approval_status: "approved",
  approval_method: "parent_pays",
  paid_at: "2026-11-02T01:00:00Z",
};

describe("PaymentsTab 신청자와 결제자 이름", () => {
  it("본인 이름과 연결된 학부모 이름을 서버 경로로 읽어 상세 모달에 보여준다", async () => {
    renderTab([PARENT_PAID_ORDER]);
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "mypage/student-parent",
        expect.anything(),
      ),
    );
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(await screen.findByText("김학생(학생)")).toBeInTheDocument();
    expect(screen.getByText("김학부모 학부모님")).toBeInTheDocument();
  });

  it("학부모 조회가 실패해도 본인 이름은 보여주고 결제자는 기본 문구다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/profile") return PROFILE;
      throw new ApiError({ status: 500, code: "X", detail: "boom" });
    });
    renderTab([PARENT_PAID_ORDER]);
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(await screen.findByText("김학생(학생)")).toBeInTheDocument();
    expect(screen.getByText("학부모님")).toBeInTheDocument();
  });
});

// 동의만 한 주문. 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (가), (나):
// 동의 뒤 학생 신청 내역은 "학부모 동의 완료, 결제하기"이고 학생이 결제 화면에서 결제한다.
describe("PaymentsTab 읽기 실패", () => {
  it("결제 내역을 못 읽으면 빈 상태 대신 오류 안내를 보여준다", () => {
    renderTab([], true);

    expect(
      screen.getByText(
        "결제 내역을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("아직 신청한 서비스가 없어요"),
    ).not.toBeInTheDocument();
  });
});

describe("PaymentsTab 동의만 한 주문", () => {
  const CONSENTED = {
    ...ORDER,
    approval_status: "approved",
    approval_method: "consent_only",
  };

  it("배지는 학부모 동의 완료, 결제하기이고 행을 누르면 학생 결제 화면으로 간다", async () => {
    renderTab([CONSENTED]);

    expect(screen.getByText("학부모 동의 완료, 결제하기")).toBeInTheDocument();
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/checkout?order=order_1_abc",
    );
  });

  it("학부모가 직접 결제하려고 수락한 주문은 지금 문구 그대로다", async () => {
    renderTab([
      { ...ORDER, approval_status: "approved", approval_method: "parent_pays" },
    ]);

    expect(screen.getByText("결제 대기")).toBeInTheDocument();
  });
});

// 학생 본인 결제 주문(approval_method='self'). decisions (1)-2, (2)-5: 학생이 결제자라 결제자 화면을 그대로 쓴다.
describe("PaymentsTab 학생 본인 주문", () => {
  const SELF = {
    ...ORDER,
    approval_status: "approved",
    approval_method: "self",
  };
  const SELF_PAID = {
    ...SELF,
    status: "paid",
    status_word: "결제 완료",
    paid_at: "2026-11-02T01:00:00Z",
    max_refund_amount: 1000,
  };

  it("결제 전 주문은 결제 대기로 보이고 누르면 학생 결제 화면으로 간다", () => {
    renderTab([SELF]);
    expect(screen.getByText("결제 대기")).toBeInTheDocument();
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(screen.getByTestId("location")).toHaveTextContent(
      "/checkout?order=order_1_abc",
    );
  });

  it("결제한 주문은 결제 상세 내역과 영수증을 보여준다", async () => {
    renderTab([SELF_PAID]);
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(await screen.findByText("결제 상세 내역")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "영수증 보기" }));
    expect(
      await screen.findByRole("dialog", { name: /영수증/ }),
    ).toBeInTheDocument();
  });

  it("환불은 학부모 확인 안내 없이 본인이 바로 신청한다", async () => {
    renderTab([SELF_PAID]);
    fireEvent.click(screen.getByText("위닝 목표관리"));
    fireEvent.click(await screen.findByRole("button", { name: "환불 신청" }));

    expect(await screen.findByText("환불을 신청할게요")).toBeInTheDocument();
    expect(screen.queryByText(/학부모님이 하셨어요/)).not.toBeInTheDocument();
  });
});

// 정렬(소유자 결정 2026-12-10): 상태 묶음 순, 같은 묶음은 신청일 최신순. 서버는 신청일 최신순으로만 준다.
describe("PaymentsTab 정렬", () => {
  it("상태 묶음 순으로 놓고 같은 묶음 안에서는 신청일 최신순이다", () => {
    const order = (name: string, createdAt: string, extra = {}) => ({
      ...ORDER,
      id: `order_${name}`,
      order_name: name,
      created_at: createdAt,
      ...extra,
    });
    const { container } = renderTab([
      order("ended-newest", "2026-12-05T00:00:00Z", {
        status: "refunded",
        status_word: "환불 완료",
      }),
      order("done", "2026-12-04T00:00:00Z", {
        status: "paid",
        status_word: "결제 완료",
        approval_status: "approved",
      }),
      order("todo-old", "2026-11-01T00:00:00Z"),
      order("todo-new", "2026-12-01T00:00:00Z"),
    ]);

    const text = container.textContent ?? "";
    const position = (name: string) => text.indexOf(name);
    expect(position("todo-new")).toBeGreaterThan(-1);
    expect(position("todo-new")).toBeLessThan(position("todo-old"));
    expect(position("todo-old")).toBeLessThan(position("done"));
    expect(position("done")).toBeLessThan(position("ended-newest"));
  });
});

// 토스가 환불 계좌를 거절하면 결제한 사람의 마이페이지에서 다시 받는다(REV-02-1#2.8). 학생이 결제한 주문은 학생이 결제한 사람이다.
describe("PaymentsTab 거절된 환불 계좌", () => {
  const PAID = {
    ...PARENT_PAID_ORDER,
    approval_method: "consent_only",
  };
  const REFUND = {
    id: 7,
    order_id: "order_1_abc",
    order_name: "위닝 목표관리",
    status: "approved",
    approval_status: "approved",
    needs_refund_account: true,
    account_rejected: true,
  };

  it("배지는 환불계좌 입력 필요이고 행을 누르면 다시 입력하는 창이 열린다", async () => {
    renderTab([PAID], false, [REFUND]);

    expect(screen.getByText("환불계좌 입력 필요")).toBeInTheDocument();
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(
      await screen.findByText("환불받을 계좌를 다시 입력해 주세요"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "입력하신 계좌로는 환불할 수 없었어요. 계좌번호와 예금주를 확인해 주세요.",
      ),
    ).toBeInTheDocument();
  });
});

// 반려한 자동 취소 실패 신청은 결제한 사람이 다시 신청한다(REV-02#1).
describe("PaymentsTab 반려한 환불 다시 신청", () => {
  const PAID = { ...PARENT_PAID_ORDER, approval_method: "consent_only" };
  const REFUND = {
    id: 7,
    order_id: "order_1_abc",
    order_name: "위닝 목표관리",
    status: "rejected",
    approval_status: "approved",
    can_reapply: true,
  };

  it("REV-02#1: 행을 눌러 다시 신청하면 그 신청 id 를 보낸다", async () => {
    mocks.post.mockResolvedValue({ id: 8 });
    renderTab([PAID], false, [REFUND]);

    expect(screen.getByText("환불 다시 신청 가능")).toBeInTheDocument();
    fireEvent.click(screen.getByText("위닝 목표관리"));
    fireEvent.click(
      await screen.findByRole("button", { name: "다시 신청하기" }),
    );

    await vi.waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("mypage/refund-reapply", {
        json: { refund_request_id: 7 },
      }),
    );
  });
});

describe("PaymentsTab 프리미엄 사이트(COM-019)", () => {
  beforeAll(() => {
    site.features.checkout = false;
  });
  afterAll(() => {
    site.features.checkout = true;
  });

  it("결제 대기 주문을 눌러도 결제 화면으로 가지 않는다", async () => {
    renderTab([
      { ...ORDER, approval_status: "approved", approval_method: "self" },
    ]);
    fireEvent.click(screen.getByText("위닝 목표관리"));

    expect(screen.getByTestId("location")).not.toHaveTextContent("/checkout");
  });
});
