import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { ServiceGroup } from "@/lib/products";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import PricingSelling from "@/pages/pricing/PricingSelling";
import { BODY, TITLE } from "@/pages/pricing/parentPricingCopy";

// 학부모 열람 허용(결제 버튼만 차단) — 팀 리드 결정, 2026-09-28.
// ParentPricingBlockedModal 이 쓰던 문구를 그대로 재사용한다(parentPricingCopy.ts).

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
];

const tenants = vi.hoisted(() => ({ hook: vi.fn() }));

vi.mock("@/lib/products", () => ({
  useProducts: () => ({
    services: SERVICES,
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useMatchedTenantIds: (...args: unknown[]) => {
    tenants.hook(...args);
    return { ids: [] };
  },
  filterOrgProducts: (services: ServiceGroup[]) => services,
}));

const api = vi.hoisted(() => ({
  get: vi.fn(),
  coupons: [] as unknown[],
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => {
      api.get(...args);
      return { json: async () => ({ items: api.coupons }) };
    },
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
  return render(
    <QueryTestProvider>
      <MemoryRouter>
        <PricingSelling viewer={viewer} />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

function firstRadio() {
  const radio = screen.getAllByRole("radio")[0];
  if (!radio) throw new Error("radio를 찾지 못했습니다");
  return radio;
}

describe("PricingSelling parent viewer", () => {
  it("parent 뷰는 안내 배너 제목·본문을 보여준다", () => {
    renderPricing("parent");

    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(screen.getByText(BODY)).toBeInTheDocument();
  });

  it("parent 뷰는 상품을 선택해도 결제하기 버튼이 없고 안내 문구만 보이며 /checkout으로 이동하지 않는다", () => {
    renderPricing("parent");

    fireEvent.click(firstRadio());

    expect(
      screen.queryByRole("button", { name: /결제하기/ }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText(BODY).length).toBeGreaterThan(0);
    expect(mockNavigate).not.toHaveBeenCalledWith("/checkout");
  });

  it("guest(기본)는 배너가 없고 상품 선택 시 결제하기 버튼이 존재한다", () => {
    renderPricing();

    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();

    fireEvent.click(firstRadio());

    expect(
      screen.getAllByRole("button", { name: /결제하기/ }).length,
    ).toBeGreaterThan(0);
  });
});

describe("PricingSelling 소속 한정 상품", () => {
  it("PRD-02#5.4 소속 목록은 보는 사람 기준으로 좁혀 읽는다", () => {
    renderPricing();

    expect(tenants.hook).toHaveBeenCalledWith(undefined, { narrow: true });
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
  // 이 바는 sm 이상에서만 보인다. CSS(src/index.css)가 값으로 구분해 모바일에는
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
