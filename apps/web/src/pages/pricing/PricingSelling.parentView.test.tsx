import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/client";
import type { ServiceGroup } from "@/lib/products";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import PricingSelling from "@/pages/pricing/PricingSelling";

// 학부모 직접 결제(parent-purchase). 학부모는 본인 또는 연결된 자녀를 골라 상품을 담고 주문을 만든다.

function product(id: string, name: string, price: number) {
  return {
    id,
    name,
    listPrice: price,
    price,
    badge: null,
    recommended: false,
    isOrderable: true,
    tenantId: null,
    saleEndsAt: null,
  };
}

const SERVICES: ServiceGroup[] = [
  {
    key: "goal",
    name: "위닝 목표관리",
    desc: "",
    order: 0,
    products: [
      {
        id: "product-1",
        name: "12개월 이용권",
        listPrice: 100000,
        price: 80000,
        badge: null,
        recommended: false,
        isOrderable: true,
        tenantId: null,
        saleEndsAt: null,
      },
    ],
  },
  {
    key: "mentor",
    name: "위닝 콜멘토",
    desc: "",
    order: 1,
    products: [
      {
        id: "mentor-1",
        name: "[1회] 콜멘토",
        listPrice: 50000,
        price: 50000,
        badge: null,
        recommended: false,
        isOrderable: false,
        tenantId: null,
        saleEndsAt: null,
      },
    ],
  },
  {
    key: "diagnose",
    name: "학습 진단",
    desc: "",
    order: 2,
    products: [product("diagnose-1", "진단 1회", 30000)],
  },
  {
    key: "growth",
    name: "성장 설계",
    desc: "",
    order: 3,
    products: [product("growth-1", "성장 설계 1회", 40000)],
  },
];

vi.mock("@/lib/products", () => ({
  useProducts: () => ({
    services: api.services ?? SERVICES,
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useMatchedTenantIds: (studentProfileId?: string | null) => {
    api.matched(studentProfileId);
    return { ids: [] };
  },
  filterOrgProducts: (services: ServiceGroup[]) => services,
}));

const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  matched: vi.fn(),
  services: null as ServiceGroup[] | null,
  coupons: [] as unknown[],
  children: [] as unknown[],
  usable: { items: [] as unknown[] },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => {
      api.get(...args);
      return {
        json: async () => {
          if (args[0] === "mypage/children") return { items: api.children };
          if (args[0] === "checkout/usable-coupons") return api.usable;
          return { items: api.coupons };
        },
      };
    },
    post: (...args: unknown[]) => ({
      json: async () => api.post(...args),
    }),
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
    },
  },
}));

const mockNavigate = vi.fn();
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => mockNavigate };
});

function renderPricing(viewer: "guest" | "parent" = "guest") {
  const parentProps = viewer === "parent" ? { parentUserId: "parent-1" } : {};
  return render(
    <QueryTestProvider>
      <MemoryRouter>
        <PricingSelling viewer={viewer} {...parentProps} />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

function firstRadio() {
  const radio = screen.getAllByRole("radio")[0];
  if (!radio) throw new Error("radio를 찾지 못했습니다");
  return radio;
}

function CHILD(id: string, name: string, status: string) {
  return {
    link_id: `link-${id}`,
    student_profile_id: id,
    link_status: status,
    linked_at: null,
    student_name: name,
    school_type: null,
    school_name: null,
    services: [],
  };
}

const CREATED = {
  orderId: "order-1",
  orderName: "진단 1회",
  listAmount: 30000,
  discountAmount: 0,
  amount: 30000,
};

beforeEach(() => {
  api.get.mockClear();
  api.post.mockReset();
  api.matched.mockClear();
  mockNavigate.mockClear();
  api.coupons = [];
  api.children = [];
  api.services = null;
  api.usable = { items: [] };
});

describe("PricingSelling parent viewer", () => {
  it("학부모 본인(나)은 진단과 성장 상품만 보이고 쿠폰 선택이 없다", async () => {
    renderPricing("parent");

    expect(await screen.findByText("학습 진단")).toBeInTheDocument();
    expect(screen.getByText("성장 설계")).toBeInTheDocument();
    expect(screen.queryByText("위닝 목표관리")).not.toBeInTheDocument();
    expect(screen.queryByText("쿠폰 선택")).not.toBeInTheDocument();
  });

  it("본인 상품을 골라 결제하면 주문을 만들고 결제 화면으로 간다", async () => {
    api.post.mockResolvedValue(CREATED);
    renderPricing("parent");

    fireEvent.click(await screen.findByRole("radio", { name: /진단 1회/ }));
    fireEvent.click(
      (
        await screen.findAllByRole("button", { name: /결제하기/ })
      )[0] as HTMLElement,
    );

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith("/checkout?order=order-1"),
    );
    expect(api.post).toHaveBeenCalledWith("checkout/parent-purchase", {
      json: { userId: "parent-1", items: [{ id: "diagnose-1" }] },
      headers: expect.objectContaining({
        "Idempotency-Key": expect.any(String),
      }),
    });
  });

  it("승인된 자녀만 결제 대상으로 고를 수 있고 자녀 몫은 모든 상품을 보인다", async () => {
    api.children = [
      CHILD("c1", "민수", "approved"),
      CHILD("c2", "영희", "pending"),
    ];
    api.post.mockResolvedValue(CREATED);
    renderPricing("parent");

    expect(
      await screen.findByRole("radio", { name: "민수" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("radio", { name: "영희" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("위닝 목표관리")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "민수" }));

    expect(await screen.findByText("위닝 목표관리")).toBeInTheDocument();
    expect(api.matched).toHaveBeenLastCalledWith("c1");

    fireEvent.click(screen.getByRole("radio", { name: /12개월 이용권/ }));
    fireEvent.click(
      (
        await screen.findAllByRole("button", { name: /결제하기/ })
      )[0] as HTMLElement,
    );

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0]?.[1].json).toEqual({
      userId: "c1",
      items: [{ id: "product-1" }],
    });
  });

  it("자녀 몫은 자녀 기준으로 쿠폰을 불러와 할인된 금액으로 주문한다", async () => {
    api.children = [CHILD("c1", "민수", "approved")];
    api.coupons = [{ id: "public", title: "공개 쿠폰", valid_until: null }];
    api.usable = {
      items: [
        {
          id: "k1",
          title: "신규 가입 쿠폰",
          discount_amount: 3000,
          min_amount: null,
          valid_until: null,
          is_active: true,
          eligible: true,
          reason: null,
          owner_is_student: false,
        },
      ],
    };
    api.post.mockResolvedValue(CREATED);
    renderPricing("parent");

    fireEvent.click(await screen.findByRole("radio", { name: "민수" }));
    fireEvent.click(
      await screen.findByRole("radio", { name: /12개월 이용권/ }),
    );

    fireEvent.click(
      await screen.findByRole("button", { name: /신규 가입 쿠폰/ }),
    );

    expect(api.get).toHaveBeenCalledWith("checkout/usable-coupons", {
      searchParams: { subtotal: 80000, studentProfileId: "c1" },
      signal: expect.any(AbortSignal),
    });
    expect(screen.getByText("쿠폰 선택")).toBeInTheDocument();
    expect(screen.queryByText("쿠폰 안내")).not.toBeInTheDocument();
    const payButtons = screen.getAllByRole("button", {
      name: /77,000원 결제하기/,
    });
    fireEvent.click(payButtons[0] as HTMLElement);

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0]?.[1].json).toEqual({
      userId: "c1",
      items: [{ id: "product-1" }],
      couponIds: ["k1"],
    });
  });

  it("자녀 몫 쿠폰은 한 장만 골라지고 새로 고르면 앞의 쿠폰이 풀린다", async () => {
    api.children = [CHILD("c1", "민수", "approved")];
    const coupon = (id: string, title: string, discount: number) => ({
      id,
      title,
      discount_amount: discount,
      min_amount: null,
      valid_until: null,
      is_active: true,
      eligible: true,
      reason: null,
      owner_is_student: false,
    });
    api.usable = {
      items: [
        coupon("k1", "신규 가입 쿠폰", 3000),
        coupon("k2", "친구 쿠폰", 2000),
      ],
    };
    api.post.mockResolvedValue(CREATED);
    renderPricing("parent");

    fireEvent.click(await screen.findByRole("radio", { name: "민수" }));
    fireEvent.click(
      await screen.findByRole("radio", { name: /12개월 이용권/ }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /신규 가입 쿠폰/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: /친구 쿠폰/ }));

    fireEvent.click(
      screen.getAllByRole("button", {
        name: /78,000원 결제하기/,
      })[0] as HTMLElement,
    );

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0]?.[1].json).toEqual({
      userId: "c1",
      items: [{ id: "product-1" }],
      couponIds: ["k2"],
    });
  });

  it("기관 한정 상품이 담기면 쿠폰을 읽지 않고 쿠폰 선택을 숨기며 쿠폰 없이 주문한다", async () => {
    api.children = [CHILD("c1", "민수", "approved")];
    api.services = SERVICES.map((service) =>
      service.key === "goal"
        ? {
            ...service,
            products: [
              ...service.products,
              {
                ...product("org-1", "기관 특가 이용권", 60000),
                tenantId: "tenant-1",
              },
            ],
          }
        : service,
    );
    api.usable = {
      items: [
        {
          id: "k1",
          title: "신규 가입 쿠폰",
          discount_amount: 3000,
          min_amount: null,
          valid_until: null,
          is_active: true,
          eligible: true,
          reason: null,
          owner_is_student: false,
        },
      ],
    };
    api.post.mockResolvedValue(CREATED);
    renderPricing("parent");

    fireEvent.click(await screen.findByRole("radio", { name: "민수" }));
    fireEvent.click(
      await screen.findByRole("radio", { name: /12개월 이용권/ }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /신규 가입 쿠폰/ }),
    );
    api.get.mockClear();

    fireEvent.click(screen.getByRole("radio", { name: /기관 특가 이용권/ }));

    await waitFor(() =>
      expect(screen.queryByText("쿠폰 선택")).not.toBeInTheDocument(),
    );
    expect(api.get).not.toHaveBeenCalledWith(
      "checkout/usable-coupons",
      expect.anything(),
    );
    fireEvent.click(
      (
        await screen.findAllByRole("button", { name: /60,000원 결제하기/ })
      )[0] as HTMLElement,
    );

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0]?.[1].json).toEqual({
      userId: "c1",
      items: [{ id: "org-1" }],
    });
  });

  it.each([
    ["CHILD_NOT_LINKED", "연결이 확인되지 않은 자녀예요."],
    ["PURCHASE_PRODUCT_NOT_ALLOWED", "선택한 상품은 결제할 수 없어요."],
    ["PURCHASE_COUPON_NOT_ALLOWED", "선택한 쿠폰은 사용할 수 없어요."],
  ])("결제 요청이 %s 로 거절되면 안내 문구를 보인다", async (code, text) => {
    api.post.mockRejectedValue(
      new ApiError({ status: 409, code, detail: "거절", supportCode: null }),
    );
    renderPricing("parent");

    fireEvent.click(await screen.findByRole("radio", { name: /진단 1회/ }));
    fireEvent.click(
      (
        await screen.findAllByRole("button", { name: /결제하기/ })
      )[0] as HTMLElement,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
  });

  it("guest(기본)는 상품 선택 시 결제하기 버튼이 존재한다", () => {
    renderPricing();

    fireEvent.click(firstRadio());

    expect(
      screen.getAllByRole("button", { name: /결제하기/ }).length,
    ).toBeGreaterThan(0);
  });
});

describe("PricingSelling 금액 용어", () => {
  it("요약과 고정 바가 정가 합계, 장기이용 할인을 빼기 기호와 함께 보인다", () => {
    renderPricing();

    fireEvent.click(firstRadio());

    expect(screen.queryByText(/총 판매가|총 할인/)).not.toBeInTheDocument();
    expect(screen.getAllByText("정가 합계")).toHaveLength(2);
    expect(screen.getAllByText("장기이용 할인")).toHaveLength(2);
    expect(screen.getAllByText("-20,000원")).toHaveLength(2);
    expect(document.querySelector("[data-pay-bar]")).toHaveTextContent(
      "-20,000원",
    );
  });
});

describe("PricingSelling 고정 바 스크롤 여백", () => {
  // 이 바는 sm 이상에서만 보인다. CSS(apps/web/src/index.css)가 값으로 구분해 모바일에는
  // 하단 여백을 주지 않는다(jsdom 은 CSS 를 계산하지 못해 속성 값만 확인한다).
  it("데스크톱 전용 고정 바는 sm 값으로 표시한다", () => {
    renderPricing();

    fireEvent.click(firstRadio());

    expect(document.querySelector("[data-pay-bar]")).toHaveAttribute(
      "data-pay-bar",
      "sm",
    );
  });
});

describe("PricingSelling 콜멘토 제공 예정", () => {
  it("콜멘토는 안내 문구와 함께 보이지만 선택해도 결제하기 버튼이 생기지 않는다", () => {
    renderPricing();

    expect(
      screen.getByText("위닝 콜멘토 서비스는 2026년 말부터 제공될 예정입니다."),
    ).toBeInTheDocument();
    const mentorRadio = screen.getByRole("radio", { name: /콜멘토/ });
    expect(mentorRadio).toBeDisabled();

    fireEvent.click(mentorRadio);

    expect(
      screen.queryByRole("button", { name: /결제하기/ }),
    ).not.toBeInTheDocument();
  });
});

describe("PricingSelling 쿠폰 안내", () => {
  it("/api/site/coupons 로 읽은 쿠폰 문구를 마감 안내와 함께 보인다", async () => {
    api.coupons = [
      { id: "c1", title: "4만원 이상 결제 시 3,000원 할인", valid_until: null },
    ];
    renderPricing();

    expect(
      await screen.findByText("4만원 이상 결제 시 3,000원 할인"),
    ).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("site/coupons", {
      signal: expect.any(AbortSignal),
    });
  });

  it("쿠폰이 없으면 쿠폰 안내 블록을 그리지 않는다", async () => {
    api.coupons = [];
    renderPricing();

    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText(/쿠폰/)).not.toBeInTheDocument();
  });
});
