import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import Pricing from "@/pages/Pricing";

// 학부모 회원의 /pricing 진입이 더 이상 차단 모달이 아니라 PricingSelling을
// viewer="parent"로 렌더하는지 검증한다(팀 리드 결정, 2026-09-28).

vi.mock("@/lib/products", () => ({
  useProducts: () => ({
    services: [],
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useMatchedTenantIds: () => ({ ids: [] }),
  filterOrgProducts: (services: unknown[]) => services,
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: () => ({ json: async () => ({ items: [] }) }) },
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

vi.mock("@/hooks/useMemberType", () => ({
  useMemberType: vi.fn(),
}));

import { useMemberType } from "@/hooks/useMemberType";

const mockUseMemberType = vi.mocked(useMemberType);

function renderPricingPage() {
  return render(
    <QueryTestProvider>
      <MemoryRouter>
        <Pricing />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

describe("Pricing 역할 분기", () => {
  it("parent 회원은 PricingSelling을 viewer=parent로 렌더하고 /mypage로 이동시키지 않는다", () => {
    mockUseMemberType.mockReturnValue({
      loading: false,
      userId: "user-1",
      memberType: "parent",
      kind: "parent",
      error: null,
      refetch: vi.fn(),
    });

    renderPricingPage();

    // PricingSelling 본문(상품 선택 h1)이 렌더돼야 한다. 예전 차단 모달은 h1이 없는 빈 화면이었다.
    expect(
      screen.getByRole("heading", { name: "결제할 서비스를 선택해 주세요" }),
    ).toBeInTheDocument();
    // 예전 모달은 dialog role로 렌더됐다 — 더 이상 모달이 아니어야 한다.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalledWith("/mypage", expect.anything());
  });
});
