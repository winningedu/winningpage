import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  requestPayment: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => {
  const wrap =
    (fn: (...args: unknown[]) => Promise<unknown>) =>
    (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await fn(...args)),
    });
  return {
    ...(await importOriginal<typeof import("@/lib/http/client")>()),
    api: {
      get: (...args: unknown[]) => wrap(mocks.get)(...args),
      post: (...args: unknown[]) => wrap(mocks.post)(...args),
    },
  };
});

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("@winning/core/time/zone.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@winning/core/time/zone.js")>()),
  // tz-literal-ok: 테스트가 브라우저 시간대를 고정한다
  browserTimeZone: () => "Asia/Seoul",
}));

vi.mock("@/hooks/useTermsDocs", () => ({
  useTermsDocs: () => ({
    docs: {
      refund_notice: { title: "환불", content: "환불 안내" },
      payment_terms: { title: "약관", content: "약관 본문" },
      payment_consent: { title: "동의", content: "동의 본문" },
    },
    loading: false,
    error: null,
  }),
}));

const PRODUCT = (id: string, price: number) => ({
  id,
  name: `상품 ${id}`,
  listPrice: price,
  price,
  badge: null,
  recommended: false,
  isOrderable: true,
  tenantId: null,
  saleEndsAt: null,
});

vi.mock("@/lib/products", () => ({
  filterOrgProducts: (services: unknown[]) => services,
  useMatchedTenantIds: () => ({ ids: [], loaded: true }),
  useProducts: () => ({
    services: [
      {
        key: "goal",
        name: "목표관리",
        desc: "",
        order: 1,
        products: [PRODUCT("p1", 10000), PRODUCT("p2", 20000)],
      },
    ],
    loading: false,
    error: null,
  }),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
}));

vi.mock("@/lib/toss", () => ({
  ANONYMOUS: "ANONYMOUS",
  getTossPayments: async () => ({
    payment: () => ({ requestPayment: mocks.requestPayment }),
  }),
}));

import { ApiError } from "@/lib/http/client";
import ParentCheckout from "@/pages/checkout/ParentCheckout";

const ORDER = {
  id: "o1",
  status: "pending",
  approval_status: "requested",
  approval_method: "parent_pays",
  order_name: "테스트 주문",
  list_amount: 10000,
  discount_amount: 0,
  amount: 10000,
  student_profile_id: "s1",
  requested_at: "2026-12-11T01:00:00Z",
  responded_at: null as string | null,
};
const ITEM = {
  id: 7,
  name: "상품 p1",
  list_price: 10000,
  price: 10000,
  quantity: 1,
  product_id: "p1",
  service_key: "goal",
};
const COUPON = {
  id: "c1",
  title: "신규 쿠폰",
  discount_amount: 1000,
  min_amount: 0,
  valid_until: null,
  is_active: true,
  eligible: true,
  reason: null as string | null,
  owner_is_student: true,
};
const RESPONDED = {
  items: [
    {
      order_id: "o1",
      status: "pending",
      approval_status: "approved",
      amount: 9000,
      discount_amount: 1000,
      applied_coupon_ids: ["c1"],
      skipped_coupon_ids: [],
    },
  ],
};

const PROFILE = {
  id: "p1",
  name: "김학부모",
  email: "p@example.com",
  phone: null,
  guardian_phone: null,
  region: null,
  school_type: null,
  school_name: null,
  member_type: "parent",
  role: "user",
  birth_date: null,
  gender: null,
  time_zone: "UTC",
  marketing_agreed: null,
  ads_agreed: null,
};

function serve({
  agreed = true,
  coupons = [COUPON],
  profile = PROFILE as Record<string, unknown>,
  order = ORDER,
  item = ITEM,
  couponDiscountAmount = 0,
  bundle = [] as unknown[],
} = {}) {
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "mypage/profile") return profile;
    if (path === "mypage/bundle-items") return { items: bundle };
    if (path === "checkout/order") {
      return {
        order,
        items: [item],
        coupon_discount_amount: couponDiscountAmount,
      };
    }
    if (path === "checkout/usable-coupons") {
      return { items: coupons };
    }
    if (path === "checkout/payment-agreement") return { agreed };
    if (path === "checkout/entitlement-preview") {
      return {
        items: [{ name: "목표관리", expiresAt: "2027-01-07T15:00:00Z" }],
      };
    }
    throw new Error(`unexpected GET ${path}`);
  });
}

function renderCheckout() {
  render(
    <MemoryRouter initialEntries={["/checkout/parent?order=o1"]}>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: {
              queries: { retry: false },
              mutations: { retry: 0 },
            },
          })
        }
      >
        <ParentCheckout />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const payButton = () => screen.findByRole("button", { name: /결제하기$/ });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.requestPayment.mockResolvedValue(undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("ParentCheckout 서버 호출", () => {
  it("쿠폰 목록을 주문 id, 금액, 학생 id 로 읽어 보여준다", async () => {
    serve();
    renderCheckout();

    expect(await screen.findByText("신규 쿠폰")).toBeVisible();
    expect(mocks.get).toHaveBeenCalledWith(
      "checkout/usable-coupons",
      expect.objectContaining({
        searchParams: {
          orderId: "o1",
          subtotal: 10000,
          studentProfileId: "s1",
        },
      }),
    );
  });

  it("쿠폰 목록을 못 읽으면 안내 문구를 보인다", async () => {
    serve();
    mocks.get.mockImplementation(async (path: string) => {
      if (path === "checkout/usable-coupons") {
        throw new ApiError({
          status: 500,
          code: "INTERNAL_ERROR",
          detail: "x",
        });
      }
      if (path === "checkout/payment-agreement") return { agreed: true };
      return { order: ORDER, items: [ITEM], coupon_discount_amount: 0 };
    });
    renderCheckout();

    expect(await screen.findByText("쿠폰을 불러오지 못했어요.")).toBeVisible();
  });

  it("없는 쿠폰 코드는 안내하고, 있는 코드는 목록에 더해 고른다", async () => {
    serve({ coupons: [] });
    mocks.post.mockResolvedValueOnce({ items: [] });
    renderCheckout();
    const input = await screen.findByPlaceholderText("쿠폰 코드 입력");

    fireEvent.change(input, { target: { value: "NOPE" } });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(
      await screen.findByText("유효하지 않은 쿠폰 코드예요."),
    ).toBeVisible();
    expect(mocks.post).toHaveBeenCalledWith(
      "checkout/coupon-by-code",
      expect.objectContaining({
        json: {
          orderId: "o1",
          code: "NOPE",
          subtotal: 10000,
          studentProfileId: "s1",
        },
      }),
    );

    mocks.post.mockResolvedValueOnce({ items: [COUPON] });
    fireEvent.change(input, { target: { value: "WELCOME" } });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    expect(await screen.findByText("신규 쿠폰")).toBeVisible();
  });

  it("서비스 제공 코드는 쓰지 않고 마이페이지에서 받으라고 알린다 (CPN-02#4.16)", async () => {
    serve({ coupons: [] });
    mocks.post.mockResolvedValueOnce({
      items: [
        {
          ...COUPON,
          title: "무료 진단",
          discount_amount: 0,
          eligible: false,
          reason: "service_code",
        },
      ],
    });
    renderCheckout();
    const input = await screen.findByPlaceholderText("쿠폰 코드 입력");

    fireEvent.change(input, { target: { value: "SVC" } });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));

    expect(
      await screen.findByText("마이페이지 쿠폰에서 받을 수 있는 코드예요"),
    ).toBeVisible();
    expect(screen.queryByText("무료 진단")).not.toBeInTheDocument();
  });

  it("처음 동의하는 회원은 약관 동의를 먼저 기록한 뒤 쿠폰 id 와 Idempotency-Key 로 수락하고 확정 금액으로 결제창을 연다", async () => {
    serve({ agreed: false });
    mocks.post.mockImplementation(async (path: string) =>
      path === "checkout/agree-payment-terms" ? { agreed: true } : RESPONDED,
    );
    renderCheckout();
    await screen.findByText("신규 쿠폰");
    await waitFor(() =>
      expect(screen.getAllByRole("checkbox")).toHaveLength(2),
    );
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByText("신규 쿠폰"));

    fireEvent.click(await payButton());

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.post.mock.calls.map((c) => c[0])).toEqual([
      "checkout/agree-payment-terms",
      "checkout/respond-enrollment",
    ]);
    expect(mocks.post.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({
        json: { orderId: "o1", approve: true, couponIds: ["c1"] },
        headers: { "Idempotency-Key": expect.any(String) },
      }),
    );
    expect(mocks.requestPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: { currency: "KRW", value: 9000 },
        orderId: "o1",
      }),
    );
  });

  it("이미 동의한 회원은 약관 동의를 다시 기록하지 않는다", async () => {
    serve({ agreed: true });
    mocks.post.mockResolvedValue(RESPONDED);
    renderCheckout();

    fireEvent.click(await payButton());

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.post.mock.calls.map((c) => c[0])).toEqual([
      "checkout/respond-enrollment",
    ]);
  });

  it("약관 동의 기록이 실패하면 수락하지 않고 실패 문구를 보인다", async () => {
    serve({ agreed: false });
    mocks.post.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderCheckout();
    await screen.findByText("신규 쿠폰");
    await waitFor(() =>
      expect(screen.getAllByRole("checkbox")).toHaveLength(2),
    );
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);

    fireEvent.click(await payButton());

    expect(await screen.findByText("결제요청에 실패했어요.")).toBeVisible();
    expect(mocks.post.mock.calls.map((c) => c[0])).toEqual([
      "checkout/agree-payment-terms",
    ]);
    expect(mocks.requestPayment).not.toHaveBeenCalled();
  });

  it.each([
    ["NOT_ORDER_PARENT", "학부모 본인만 진행할 수 있는 결제 요청이에요."],
    ["ORDER_NOT_PENDING", "이미 처리된 결제 요청이에요."],
    ["ORDER_NOT_FOUND", "결제 요청 정보를 불러오지 못했어요."],
    [
      "TIME_ZONE_REQUIRED",
      "시간대를 확인할 수 없어요. 페이지를 새로 고친 뒤 다시 시도해 주세요.",
    ],
    ["INTERNAL_ERROR", "결제요청에 실패했어요."],
  ])(
    "수락이 %s 로 실패하면 안내 문구를 보이고 결제창을 열지 않는다",
    async (code, text) => {
      serve();
      mocks.post.mockRejectedValue(
        new ApiError({ status: 409, code, detail: "서버 원문" }),
      );
      renderCheckout();

      fireEvent.click(await payButton());

      expect(await screen.findByText(text)).toBeVisible();
      expect(mocks.requestPayment).not.toHaveBeenCalled();
    },
  );

  it("학생이 결제 중이라 상품 변경이 막히면 안내하고 결제창을 열지 않는다", async () => {
    serve();
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "PAYMENT_IN_PROGRESS",
        detail: "서버 원문",
      }),
    );
    renderCheckout();
    await screen.findByText("신규 쿠폰");
    fireEvent.click(await screen.findByRole("radio", { name: /상품 p2/ }));

    fireEvent.click(await payButton());

    expect(
      await screen.findByText(
        "학생이 지금 결제하고 있어 상품을 바꿀 수 없어요.",
      ),
    ).toBeVisible();
    expect(mocks.requestPayment).not.toHaveBeenCalled();
  });

  it("결제창에 결제자의 프로필 이름을 customerName 으로 넘긴다", async () => {
    serve();
    mocks.post.mockResolvedValue(RESPONDED);
    renderCheckout();

    fireEvent.click(await payButton());

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.requestPayment).toHaveBeenCalledWith(
      expect.objectContaining({ customerName: "김학부모" }),
    );
  });

  it("프로필 이름이 없으면 수락도 결제창도 없이 안내한다(대신 채울 값이 없다)", async () => {
    serve({ profile: { ...PROFILE, name: null } });
    renderCheckout();

    fireEvent.click(await payButton());

    expect(
      await screen.findByText(
        "결제자 이름이 없어 결제할 수 없습니다. 내 정보에서 이름을 확인해 주세요.",
      ),
    ).toBeVisible();
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.requestPayment).not.toHaveBeenCalled();
  });

  it("쿠폰은 한 장만 골라지고 수락에는 마지막에 고른 쿠폰만 보낸다", async () => {
    serve({
      coupons: [COUPON, { ...COUPON, id: "c2", title: "두 번째 쿠폰" }],
    });
    mocks.post.mockResolvedValue(RESPONDED);
    renderCheckout();
    fireEvent.click(await screen.findByText("신규 쿠폰"));
    fireEvent.click(screen.getByText("두 번째 쿠폰"));

    fireEvent.click(await payButton());

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.post.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        json: { orderId: "o1", approve: true, couponIds: ["c2"] },
      }),
    );
  });

  it("서버가 쿠폰 일부를 뺐으면 금액 변경 안내를 보인다", async () => {
    serve();
    mocks.post.mockResolvedValue({
      items: [
        {
          ...RESPONDED.items[0],
          amount: 10000,
          skipped_coupon_ids: ["c1"],
        },
      ],
    });
    renderCheckout();
    fireEvent.click(await screen.findByText("신규 쿠폰"));

    fireEvent.click(await payButton());

    expect(
      await screen.findByText(
        "결제 금액이 변경됐어요. 쿠폰 적용 내용을 다시 확인해 주세요.",
      ),
    ).toBeVisible();
  });

  it("상품을 바꾸면 새 결제 요청을 만들고 그 금액으로 결제창을 연다", async () => {
    serve();
    mocks.post.mockResolvedValue({
      items: [{ order_id: "o2", amount: 20000, discount_amount: 0 }],
    });
    renderCheckout();
    await screen.findByText("신규 쿠폰");
    fireEvent.click(await screen.findByRole("radio", { name: /상품 p2/ }));

    fireEvent.click(await payButton());

    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith(
      "checkout/parent-create-enrollment",
      expect.objectContaining({
        json: { originalOrderId: "o1", productIds: ["p2"] },
        headers: { "Idempotency-Key": expect.any(String) },
      }),
    );
    expect(mocks.requestPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: { currency: "KRW", value: 20000 },
        orderId: "o2",
      }),
    );
  });
});

describe("ParentCheckout 결제 전 이용 기간", () => {
  const previewParams = () =>
    mocks.get.mock.calls
      .filter(([path]) => path === "checkout/entitlement-preview")
      .map(([, options]) => options.searchParams);

  it("서비스마다 마지막 이용일을 보이고, 상품을 바꾸면 바꾼 상품으로 다시 읽는다", async () => {
    serve();
    renderCheckout();

    expect(await screen.findByText("2027-01-07까지")).toBeVisible();
    expect(previewParams()).toEqual([{ orderId: "o1" }]);

    fireEvent.click(screen.getByRole("radio", { name: /상품 p2/ }));

    await waitFor(() =>
      expect(previewParams()).toContainEqual({
        orderId: "o1",
        productIds: "p2",
      }),
    );
  });
});

// PRD-04#5.3, 5.4
describe("ParentCheckout 결제 전 패키지 구성", () => {
  const part = (product_id: string, list_price: number) => ({
    product_id,
    program_key: "target",
    duration_months: 1,
    session_quota: null,
    list_price,
  });
  const bundleParams = () =>
    mocks.get.mock.calls
      .filter(([path]) => path === "mypage/bundle-items")
      .map(([, options]) => options.searchParams);

  it("구성과 개별 정가, 묶음할인, 패키지 할인을 보이고, 상품을 바꾸면 바꾼 상품의 구성을 보인다", async () => {
    serve({
      order: { ...ORDER, list_amount: 12000, discount_amount: 2000 },
      item: { ...ITEM, list_price: 12000 },
      bundle: [part("p1", 15000), part("p2", 30000)],
    });
    renderCheckout();

    expect(
      (await screen.findByText("개별 정가 합계")).parentElement,
    ).toHaveTextContent("15,000원");
    expect(screen.getByText("묶음할인").parentElement).toHaveTextContent(
      "-3,000원",
    );
    expect(screen.getByText("패키지 할인").parentElement).toHaveTextContent(
      "-2,000원",
    );
    expect(bundleParams()).toEqual([{ product_ids: "p1", order_id: "o1" }]);

    fireEvent.click(screen.getByRole("radio", { name: /상품 p2/ }));

    await waitFor(() =>
      expect(
        screen.getByText("개별 정가 합계").parentElement,
      ).toHaveTextContent("30,000원"),
    );
    expect(bundleParams()).toContainEqual({ product_ids: "p2" });
  });
});

describe("ParentCheckout 상품 목록과 금액 요약", () => {
  const summaryTerms = () =>
    screen.getAllByRole("term").map((term) => term.textContent);
  const summaryRows = () =>
    screen
      .getAllByRole("term")
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);

  it("할인이 없으면 총 결제 금액만 보인다", async () => {
    serve();
    renderCheckout();
    await payButton();

    expect(summaryTerms()).toEqual(["총 결제 금액"]);
  });

  it("할인과 쿠폰은 공통 용어로 보인다", async () => {
    serve({ order: { ...ORDER, list_amount: 12000, discount_amount: 2000 } });
    renderCheckout();
    fireEvent.click(await screen.findByText("신규 쿠폰"));

    expect(summaryTerms()).toEqual([
      "정가 합계",
      "장기이용 할인",
      "쿠폰 할인",
      "총 결제 금액",
    ]);
  });

  it("재개 화면은 이미 적용된 쿠폰을 장기이용 할인과 따로 보인다", async () => {
    serve({
      order: {
        ...ORDER,
        approval_status: "approved",
        list_amount: 12000,
        discount_amount: 3000,
        amount: 9000,
      },
      item: { ...ITEM, list_price: 12000 },
      couponDiscountAmount: 1000,
    });
    renderCheckout();
    await payButton();

    expect(summaryRows()).toEqual([
      ["정가 합계", "12,000원"],
      ["장기이용 할인", "-2,000원"],
      ["쿠폰 할인", "-1,000원"],
      ["총 결제 금액", "9,000원"],
    ]);
  });

  it("수락 뒤에는 다른 쿠폰을 눌러도 쿠폰 줄과 총액이 그대로다", async () => {
    serve({
      coupons: [
        COUPON,
        {
          ...COUPON,
          id: "c2",
          title: "추가 쿠폰",
          discount_amount: 2000,
        },
      ],
    });
    mocks.post.mockResolvedValue(RESPONDED);
    renderCheckout();
    fireEvent.click(await screen.findByText("신규 쿠폰"));
    fireEvent.click(await payButton());
    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());

    fireEvent.click(screen.getByText("추가 쿠폰"));

    expect(summaryRows()).toEqual([
      ["정가 합계", "10,000원"],
      ["쿠폰 할인", "-1,000원"],
      ["총 결제 금액", "9,000원"],
    ]);
  });

  it("수락 뒤에는 쿠폰 코드를 적용해도 아무것도 바뀌지 않는다", async () => {
    serve();
    mocks.post.mockResolvedValue(RESPONDED);
    renderCheckout();
    fireEvent.click(await screen.findByText("신규 쿠폰"));
    fireEvent.click(await payButton());
    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    mocks.post.mockClear();
    mocks.post.mockResolvedValue({
      items: [
        { ...COUPON, id: "c3", title: "코드 쿠폰", discount_amount: 2000 },
      ],
    });

    fireEvent.change(screen.getByPlaceholderText("쿠폰 코드 입력"), {
      target: { value: "CODE" },
    });
    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mocks.post).not.toHaveBeenCalled();
    expect(summaryRows()).toEqual([
      ["정가 합계", "10,000원"],
      ["쿠폰 할인", "-1,000원"],
      ["총 결제 금액", "9,000원"],
    ]);
  });

  it("수락 뒤에도 금액 변경 안내는 쿠폰을 눌러도 사라지지 않고, 서버가 뺀 쿠폰은 쿠폰 줄에서 빠진다", async () => {
    serve({
      coupons: [
        COUPON,
        {
          ...COUPON,
          id: "c2",
          title: "추가 쿠폰",
          discount_amount: 2000,
        },
      ],
    });
    mocks.post.mockResolvedValue({
      items: [
        {
          ...RESPONDED.items[0],
          amount: 10000,
          discount_amount: 0,
          applied_coupon_ids: [],
          skipped_coupon_ids: ["c1"],
        },
      ],
    });
    renderCheckout();
    fireEvent.click(await screen.findByText("신규 쿠폰"));
    fireEvent.click(await payButton());
    const notice =
      "결제 금액이 변경됐어요. 쿠폰 적용 내용을 다시 확인해 주세요.";
    expect(await screen.findByText(notice)).toBeVisible();

    fireEvent.click(screen.getByText("추가 쿠폰"));

    expect(screen.getByText(notice)).toBeVisible();
    expect(summaryRows()).toEqual([["총 결제 금액", "10,000원"]]);
  });

  it("수락 뒤에는 상품을 눌러도 선택이 바뀌지 않는다", async () => {
    serve();
    mocks.post.mockResolvedValue(RESPONDED);
    renderCheckout();
    fireEvent.click(await payButton());
    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("radio", { name: /상품 p2/ }));

    expect(screen.getByRole("radio", { name: /상품 p1/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /상품 p2/ })).not.toBeChecked();
  });

  it("수락 뒤에는 화살표와 Escape 를 눌러도 선택과 포커스가 그대로다", async () => {
    serve();
    mocks.post.mockResolvedValue(RESPONDED);
    renderCheckout();
    fireEvent.click(await payButton());
    await waitFor(() => expect(mocks.requestPayment).toHaveBeenCalled());
    const first = screen.getByRole("radio", { name: /상품 p1/ });
    first.focus();

    expect(fireEvent.keyDown(first, { key: "ArrowDown" })).toBe(true);
    expect(fireEvent.keyDown(first, { key: "Escape" })).toBe(true);

    expect(first).toBeChecked();
    expect(first).toHaveFocus();
    expect(screen.getByRole("radio", { name: /상품 p2/ })).not.toBeChecked();
  });

  it("재개 화면의 주문 상품은 정가와 판매가를 화면낭독기에 구분해 알린다", async () => {
    serve({
      order: { ...ORDER, approval_status: "approved" },
      item: { ...ITEM, list_price: 12000 },
    });
    renderCheckout();
    await payButton();

    expect(document.querySelector("s")).toHaveTextContent("정가 12,000원");
    expect(screen.getByText("판매가")).toHaveClass("sr-only");
  });
});

describe("재개 화면의 수락 안내", () => {
  it("학생 요청을 수락한 주문에는 이미 수락했다고 안내한다", async () => {
    serve({
      order: {
        ...ORDER,
        approval_status: "approved",
        responded_at: "2026-12-11T02:00:00Z",
      },
    });
    renderCheckout();
    await payButton();

    expect(screen.getByText(/이미 수락한 요청이에요/)).toBeInTheDocument();
  });

  it("학부모가 직접 만든 자녀 주문에는 수락 안내를 띄우지 않는다", async () => {
    serve({
      order: {
        ...ORDER,
        approval_status: "approved",
        responded_at: ORDER.requested_at,
      },
    });
    renderCheckout();
    await payButton();

    expect(
      screen.queryByText(/이미 수락한 요청이에요/),
    ).not.toBeInTheDocument();
  });
});

describe("CPN-02#7.2 CPN-02#8.1 적용할 수 없는 쿠폰의 사유", () => {
  it.each([
    ["not_applicable", "이 상품에는 쓸 수 없는 쿠폰이에요."],
    [
      "exceeds_applicable",
      "적용되는 상품의 금액이 할인 금액보다 커야 쓸 수 있어요.",
    ],
  ])("%s 는 안내하고 고를 수 없다", async (reason, text) => {
    serve({ coupons: [{ ...COUPON, eligible: false, reason }] });
    renderCheckout();

    const coupon = await screen.findByRole("button", { name: /신규 쿠폰/ });
    expect(coupon).toHaveTextContent(text);
    expect(coupon).toBeDisabled();
  });
});
