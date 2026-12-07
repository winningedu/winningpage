import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonProduct } from "@/lib/products";

const mocks = vi.hoisted(() => ({
  site: { key: "winning", features: { studentEnrollment: true } },
  parentLink: { parentId: "parent-1" } as { parentId: string } | null,
  addons: [] as unknown[],
  allowed: {} as Record<string, boolean | null>,
  apiFetch: vi.fn(),
  getPurchased: vi.fn(),
  services: [] as unknown[],
  entitlementCalls: [] as string[],
}));

vi.mock("@/config/site", () => ({ site: mocks.site }));
vi.mock("react-router", () => ({ useNavigate: () => vi.fn() }));
// 번들 구성 훅은 react-query 라 이 테스트의 관심 밖이다(이 화면의 카탈로그 구성 줄만 쓴다).
vi.mock("@/components/mypage/bundleComposition", () => ({
  useBundleCompositionMap: () => new Map(),
}));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "student-1" } }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.getPurchased(...args)),
    }),
  },
}));
vi.mock("@/lib/products", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/products")>()),
  useProducts: () => ({
    services: mocks.services,
    addons: mocks.addons,
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useMatchedTenantIds: () => ({ ids: [], loaded: true }),
}));
vi.mock("@/lib/entitlement", () => ({
  fetchEntitlement: async (serviceKey: string) => {
    mocks.entitlementCalls.push(serviceKey);
    return { allowed: mocks.allowed[serviceKey] ?? null };
  },
}));
vi.mock("@/lib/parentLink", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/parentLink")>()),
  getApprovedParentLink: async () => mocks.parentLink,
}));
vi.mock("@/lib/apiFetch", () => ({
  getAuthHeader: async () => ({ Authorization: "Bearer t" }),
  apiFetch: mocks.apiFetch,
}));

import StudentEnrollmentRequest from "./StudentEnrollmentRequest";

function addon(serviceKey: string, serviceName: string): AddonProduct {
  return {
    id: `${serviceKey}-extra`,
    name: `[추가 1회] ${serviceName}`,
    listPrice: 2000,
    price: 2000,
    badge: null,
    recommended: false,
    isOrderable: true,
    tenantId: null,
    saleEndsAt: null,
    serviceKey,
    serviceName,
  };
}

function renderPage() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <StudentEnrollmentRequest />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.services = [];
  mocks.getPurchased.mockReset();
  mocks.getPurchased.mockResolvedValue({ items: [] });
  mocks.addons = [
    addon("suhaeng", "위닝 수행평가"),
    addon("inquiry", "위닝 심화탐구"),
  ];
  mocks.allowed = { suhaeng: true, inquiry: false };
  mocks.apiFetch.mockReset();
  mocks.entitlementCalls = [];
  mocks.parentLink = { parentId: "parent-1" };
  mocks.site.key = "winning";
});

describe("StudentEnrollmentRequest 추가 이용권", () => {
  it("이용권이 있는 서비스의 추가 이용권만 보인다", async () => {
    renderPage();
    expect(await screen.findByText("[추가 1회] 위닝 수행평가")).toBeTruthy();
    expect(screen.queryByText("[추가 1회] 위닝 심화탐구")).toBeNull();
  });

  it("이용권이 있는 서비스가 없으면 섹션을 그리지 않는다", async () => {
    mocks.allowed = { suhaeng: false, inquiry: null };
    renderPage();
    await waitFor(() => expect(mocks.entitlementCalls).toHaveLength(2));
    await Promise.resolve();
    expect(screen.queryByText(/이용권 추가/)).toBeNull();
  });

  it("2회를 고르면 합계가 4,000원이고 요청 body 에 수량이 담긴다", async () => {
    mocks.apiFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        orderId: "order_1",
        amount: 4000,
        parentName: "학부모",
      }),
    });
    renderPage();
    const plus = await screen.findByRole("button", {
      name: "위닝 수행평가 추가 수량 늘리기",
    });
    fireEvent.click(plus);
    fireEvent.click(plus);
    expect(screen.getAllByText("4,000원").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "결제 요청" }));
    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalled());
    const body = JSON.parse(mocks.apiFetch.mock.calls[0]?.[1].body);
    expect(body.items).toEqual([{ id: "suhaeng-extra", quantity: 2 }]);
  });

  it("서비스를 고르면 하단 바 결제 요청 버튼 옆에 부모 결제 안내글이 보인다", async () => {
    renderPage();
    expect(
      screen.queryByText(/회원연결된 부모님이 결제를 완료하여야/),
    ).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
    const notice = screen.getByText(
      "결제요청을 하고 회원연결된 부모님이 결제를 완료하여야 서비스를 이용할 수 있습니다",
    );
    const button = screen.getByRole("button", { name: "결제 요청" });
    expect(button.parentElement?.contains(notice)).toBe(true);
  });

  it("이용권 없음 응답이면 안내 문구를 모달로 보인다", async () => {
    mocks.apiFetch.mockResolvedValue({
      ok: false,
      json: async () => ({ error: "addon_requires_live_grant" }),
    });
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "결제 요청" }));
    expect(
      await screen.findByText(
        "이용 중인 서비스의 추가 이용권만 요청할 수 있어요.",
      ),
    ).toBeTruthy();
  });
});

describe("StudentEnrollmentRequest 학부모 미연결 모달 코드 명칭", () => {
  async function openFailModal() {
    mocks.parentLink = null;
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "위닝 수행평가 추가 수량 늘리기",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "결제 요청" }));
    return screen.findByText(/아직 연결된 학부모 계정이 없어요/);
  }

  it("스쿨멘토는 학생 고유코드로 안내한다", async () => {
    mocks.site.key = "schoolmentor";
    const body = await openFailModal();
    expect(body.textContent).toContain("학생 고유코드");
    expect(body.textContent).not.toContain("연결코드");
  });

  it("위닝에듀는 연결코드로 안내한다", async () => {
    const body = await openFailModal();
    expect(body.textContent).toContain("내 연결코드");
  });
});

describe("StudentEnrollmentRequest 부산 특가 학생당 1회 구매 제한", () => {
  const product = (id: string, name: string) => ({
    id,
    name,
    listPrice: 9900,
    price: 9900,
    badge: null,
    recommended: false,
    isOrderable: true,
    tenantId: null,
    saleEndsAt: null,
  });

  beforeEach(() => {
    mocks.services = [
      {
        key: "special",
        name: "부산 특가",
        desc: "",
        order: 1,
        products: [product("b1", "부산 9900 상품")],
      },
    ];
  });

  it("본인이 결제를 마친 상품에 busan-9900 이 없으면 특가 서비스가 보인다", async () => {
    mocks.getPurchased.mockResolvedValue({
      items: [{ product_slug: "other" }, { product_slug: null }],
    });
    renderPage();

    expect(
      (await screen.findAllByText("부산 9900 상품")).length,
    ).toBeGreaterThan(0);
    expect(mocks.getPurchased).toHaveBeenCalledWith(
      "checkout/purchased-products",
      expect.anything(),
    );
  });

  it("busan-9900 을 이미 결제했으면 특가 서비스를 감춘다", async () => {
    mocks.getPurchased.mockResolvedValue({
      items: [{ product_slug: "busan-9900" }],
    });
    renderPage();

    await waitFor(() => expect(mocks.getPurchased).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryAllByText("부산 9900 상품")).toHaveLength(0),
    );
  });

  it("구매 이력을 못 읽으면 특가를 감추지 않는다", async () => {
    mocks.getPurchased.mockRejectedValue(new Error("boom"));
    renderPage();

    expect(
      (await screen.findAllByText("부산 9900 상품")).length,
    ).toBeGreaterThan(0);
  });
});
