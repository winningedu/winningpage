// 학생 결제 화면. 근거 callmentor-notes/decisions.md "2026-12-04 위닝 3차 답변 반영" 1-1 (나), (마), (바):
// 동의된 주문을 학생이 결제 화면에서 결제하고, 결제 약관 동의는 결제하는 학생이 하며, 쿠폰은 두지 않고(금액은 학부모가 동의한 요청 금액 그대로),
// 학생 결제 화면에는 전자상거래법 제13조제3항 고지를 둔다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  requestPayment: vi.fn(),
  agreed: true as boolean | null,
}));

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("@winning/core/time/zone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@winning/core/time/zone.js")>()),
  // tz-literal-ok: 테스트가 브라우저 시간대를 고정한다
  browserTimeZone: () => "Asia/Seoul",
}));

vi.mock("@/config/site", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/config/site")>();
  return { ...original, site: { ...original.site, brandName: "스쿨멘토" } };
});

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

vi.mock("@/pages/checkout/usePaymentAgreementHistory", () => ({
  usePaymentAgreementHistory: () => [mocks.agreed, vi.fn()],
}));

vi.mock("@/hooks/useTermsDocs", () => ({
  useTermsDocs: () => ({
    docs: {
      refund_notice: {
        title: "환불 안내",
        content: "7일 안에 환불할 수 있습니다.",
      },
      payment_terms: { title: "결제 약관", content: "약관" },
      payment_consent: { title: "결제 동의", content: "동의" },
    },
    loading: false,
    error: null,
  }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: "s1", email: "s@example.com" } } },
      }),
    },
  },
}));

vi.mock("@/lib/toss", () => ({
  ANONYMOUS: "ANONYMOUS",
  getTossPayments: async () => ({
    payment: () => ({ requestPayment: mocks.requestPayment }),
  }),
}));

import StudentCheckout from "@/pages/checkout/StudentCheckout";

const ORDER = {
  id: "o1",
  status: "pending",
  approval_status: "approved",
  approval_method: "consent_only",
  order_name: "테스트 주문",
  list_amount: 12000,
  discount_amount: 2000,
  amount: 10000,
  student_profile_id: "s1",
  requested_at: "2026-12-11T01:00:00Z",
  responded_at: "2026-12-11T02:00:00Z" as string | null,
};
const ITEM = {
  id: 1,
  name: "목표관리 1개월",
  list_price: 12000,
  price: 10000,
  quantity: 1,
  product_id: "p1",
  service_key: "goal",
};

const PROFILE = {
  id: "s1",
  name: "김학생",
  email: "s@example.com",
  phone: null,
  guardian_phone: null,
  region: null,
  school_type: null,
  school_name: null,
  member_type: "student",
  role: "user",
  birth_date: null,
  gender: null,
  time_zone: "UTC",
  marketing_agreed: null,
  ads_agreed: null,
};

const part = (
  program_key: string,
  duration_months: number | null,
  session_quota: number | null,
  list_price: number,
) => ({
  product_id: "p1",
  program_key,
  duration_months,
  session_quota,
  list_price,
});
// 구성 개별 정가 합계 15,000원, 정상가 12,000원, 판매가격 10,000원.
const PACKAGE_PARTS = [
  part("target", 1, null, 9000),
  part("inquiry", null, 2, 6000),
];

const PREVIEW = {
  items: [{ name: "목표관리", expiresAt: "2027-01-07T15:00:00Z" }],
};

function serve(
  order: Record<string, unknown> = ORDER,
  profile: Record<string, unknown> = PROFILE,
  bundle: unknown[] = [],
) {
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/profile") return profile;
    if (path === "mypage/bundle-items") return { items: bundle };
    if (path === "checkout/entitlement-preview") return PREVIEW;
    return { order, items: [ITEM], coupon_discount_amount: 0 };
  });
}

function renderCheckout(payerIsParent = false) {
  render(
    <MemoryRouter initialEntries={["/checkout?order=o1"]}>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <StudentCheckout orderId="o1" payerIsParent={payerIsParent} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.agreed = true;
  serve();
  mocks.requestPayment.mockResolvedValue(undefined);
});

describe("StudentCheckout", () => {
  it("상품과 학부모가 동의한 금액, 제13조제3항 고지를 보이고 쿠폰은 없다", async () => {
    renderCheckout();

    expect(await screen.findByText("목표관리 1개월")).toBeInTheDocument();
    expect(screen.getAllByText("10,000원").length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        "미성년자가 법정대리인의 동의 없이 결제하면 학생 본인 또는 법정대리인이 이 결제를 취소할 수 있어요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("쿠폰 선택")).not.toBeInTheDocument();
  });

  it("학부모가 결제자면 미성년자 취소 고지를 보이지 않는다", async () => {
    renderCheckout(true);

    expect(await screen.findByText("목표관리 1개월")).toBeInTheDocument();
    expect(
      screen.queryByText(/미성년자가 법정대리인의 동의 없이/),
    ).not.toBeInTheDocument();
  });

  // 만료 시각(2027-01-08 0시)은 배타 상한이라 마지막 이용일은 그 전날이다(PRD-04#10.6).
  it("결제 전에 서비스마다 마지막 이용일을 보인다", async () => {
    renderCheckout();

    expect(await screen.findByText("2027-01-07까지")).toBeInTheDocument();
    expect(screen.getByText("목표관리")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith(
      "checkout/entitlement-preview",
      expect.objectContaining({ searchParams: { orderId: "o1" } }),
    );
  });

  it("이용 기간을 못 읽으면 알리고 결제는 막지 않는다", async () => {
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "mypage/profile") return PROFILE;
      if (path === "checkout/entitlement-preview") throw new Error("down");
      return { order: ORDER, items: [ITEM], coupon_discount_amount: 0 };
    });
    renderCheckout();

    expect(
      await screen.findByText("이용 기간을 불러오지 못했어요."),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: /결제하기$/ }),
    ).toBeEnabled();
  });

  it("금액 요약은 정가 합계, 장기이용 할인, 총 결제 금액을 보인다", async () => {
    renderCheckout();

    expect(await screen.findByText("장기이용 할인")).toBeInTheDocument();
    expect(screen.getByText("정가 합계")).toBeInTheDocument();
    expect(screen.getByText("-2,000원")).toBeInTheDocument();
    expect(screen.queryByText("장기이용 할인 금액")).not.toBeInTheDocument();
  });

  it("할인이 0원이면 할인 줄과 정가 합계를 감춘다", async () => {
    serve({ ...ORDER, list_amount: 10000, discount_amount: 0 });
    renderCheckout();

    expect(await screen.findByText("총 결제 금액")).toBeInTheDocument();
    expect(screen.queryByText(/장기이용 할인/)).not.toBeInTheDocument();
    expect(screen.queryByText("정가 합계")).not.toBeInTheDocument();
  });

  // PRD-04#5.3, 5.4
  it("결제 전에 패키지 구성의 이름, 수량, 개별 정가와 그 합계를 보인다", async () => {
    serve(ORDER, PROFILE, PACKAGE_PARTS);
    renderCheckout();

    const target = await screen.findByText("목표관리서비스 1개월");
    expect(target.closest("li")).toHaveTextContent("개별 정가 9,000원");
    expect(
      screen.getByText("심화탐구서비스 2회").closest("li"),
    ).toHaveTextContent("개별 정가 6,000원");
    expect(screen.getByText("개별 정가 합계").parentElement).toHaveTextContent(
      "15,000원",
    );
    expect(mocks.get).toHaveBeenCalledWith(
      "mypage/bundle-items",
      expect.objectContaining({
        searchParams: { product_ids: "p1", order_id: "o1" },
      }),
    );
  });

  it("개별 정가 합계가 정상가보다 크면 그 차이를 묶음할인 줄로 보인다", async () => {
    serve(ORDER, PROFILE, PACKAGE_PARTS);
    renderCheckout();

    expect(
      (await screen.findByText("묶음할인")).parentElement,
    ).toHaveTextContent("-3,000원");
  });

  it("정상가가 개별 정가 합계보다 낮지 않으면 묶음할인 줄이 없다", async () => {
    serve(ORDER, PROFILE, [part("target", 1, null, 12000)]);
    renderCheckout();

    expect(await screen.findByText("개별 정가 합계")).toBeInTheDocument();
    expect(screen.queryByText("묶음할인")).not.toBeInTheDocument();
  });

  it("패키지의 정상가와 판매가격 차이는 패키지 할인 줄로 보인다", async () => {
    serve(ORDER, PROFILE, PACKAGE_PARTS);
    renderCheckout();

    expect(
      (await screen.findByText("패키지 할인")).parentElement,
    ).toHaveTextContent("-2,000원");
    expect(screen.queryByText("장기이용 할인")).not.toBeInTheDocument();
  });

  it("패키지 구성을 못 읽으면 알리고 결제는 막지 않는다", async () => {
    serve();
    const rest = mocks.get.getMockImplementation();
    mocks.get.mockImplementation(async (path: string, ...args: unknown[]) => {
      if (path === "mypage/bundle-items") throw new Error("down");
      return rest?.(path, ...args);
    });
    renderCheckout();

    expect(
      await screen.findByText("패키지 구성을 불러오지 못했어요."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /결제하기/ }),
    ).toBeInTheDocument();
  });

  it("결제하기는 주문 금액 그대로 토스 결제창을 연다", async () => {
    renderCheckout();

    fireEvent.click(await screen.findByRole("button", { name: /결제하기$/ }));

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.requestPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "o1",
        amount: { currency: "KRW", value: 10000 },
      }),
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it("결제창에 결제자의 프로필 이름을 customerName 으로 넘긴다", async () => {
    renderCheckout();

    fireEvent.click(await screen.findByRole("button", { name: /결제하기$/ }));

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.requestPayment).toHaveBeenCalledWith(
      expect.objectContaining({ customerName: "김학생" }),
    );
  });

  it("주문명이 비어 있으면 결제창 주문명은 현재 사이트 이름을 쓴다", async () => {
    serve({ ...ORDER, order_name: "" });
    renderCheckout();

    fireEvent.click(await screen.findByRole("button", { name: /결제하기$/ }));

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.requestPayment).toHaveBeenCalledWith(
      expect.objectContaining({ orderName: "스쿨멘토 서비스" }),
    );
  });

  it("프로필 이름이 없으면 약관 동의 기록도 결제창도 없이 안내한다(대신 채울 값이 없다)", async () => {
    mocks.agreed = false;
    serve(ORDER, { ...PROFILE, name: " " });
    renderCheckout();
    await screen.findByText("목표관리 1개월");
    for (const box of await screen.findAllByRole("checkbox")) {
      fireEvent.click(box);
    }

    fireEvent.click(await screen.findByRole("button", { name: /결제하기$/ }));

    expect(
      await screen.findByText(
        "결제자 이름이 없어 결제할 수 없습니다. 내 정보에서 이름을 확인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.requestPayment).not.toHaveBeenCalled();
  });

  it("처음 결제하는 학생은 약관 동의를 기록한 뒤 결제창을 연다", async () => {
    mocks.agreed = false;
    mocks.post.mockResolvedValue({ agreed: true });
    renderCheckout();

    await screen.findByText("목표관리 1개월");
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: /결제하기$/ }));

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith("checkout/agree-payment-terms");
    expect(mocks.post.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.requestPayment.mock.invocationCallOrder[0] as number,
    );
  });

  it("학부모가 반려한 주문은 반려를 알리고 결제 버튼이 없다", async () => {
    serve({ ...ORDER, status: "canceled", approval_status: "rejected" });
    renderCheckout();

    expect(
      await screen.findByText("학부모가 이 결제 요청을 반려했어요."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /결제하기$/ }),
    ).not.toBeInTheDocument();
  });

  it("학부모 동의 전 주문은 동의를 기다리는 중이라고 알린다", async () => {
    serve({
      ...ORDER,
      approval_status: "requested",
      approval_method: "parent_pays",
      responded_at: null,
    });
    renderCheckout();

    expect(
      await screen.findByText("학부모 동의를 기다리고 있어요."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /결제하기$/ }),
    ).not.toBeInTheDocument();
  });
});

// decisions parent-student-payment (1)-2, (2)-6: 학부모 없이 만든 본인 주문(self)도 이 화면에서 결제하고, 미성년자 취소 고지를 보인다.
describe("StudentCheckout 학생 본인 주문", () => {
  it("self 주문은 고지와 결제 버튼을 보인다", async () => {
    serve({
      ...ORDER,
      approval_method: "self",
      responded_at: ORDER.requested_at,
    });
    renderCheckout();

    expect(
      await screen.findByRole("button", { name: /10,000원 결제하기/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/법정대리인의 동의 없이 결제하면/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/쿠폰/)).not.toBeInTheDocument();
  });
});
