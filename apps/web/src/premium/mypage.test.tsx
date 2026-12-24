// 프리미엄 마이페이지(MY-006): 결제와 쿠폰 탭이 없고 그 주소를 직접 쳐도 열리지 않는다.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import MyPage from "@/pages/MyPage";

const state = vi.hoisted(() => ({ premium: true, memberType: "student" }));
vi.mock("@/config/site", () => ({
  site: {
    features: {
      get checkout() {
        return !state.premium;
      },
      get coupons() {
        return !state.premium;
      },
    },
    company: {},
  },
}));
vi.mock("@/pages/mypage/useMyPageProfile", () => ({
  useMyPageProfile: () => ({
    user: { id: "u1", email: "u@example.com" },
    profile: { id: "u1", name: "회원", member_type: state.memberType },
    loading: false,
  }),
}));
vi.mock("@/pages/mypage/useMyPageOrders", () => ({
  useMyPageOrders: () => ({ orders: [], refunds: [], reload: () => {} }),
}));
vi.mock("@/pages/mypage/usePendingOrderCount", () => ({
  usePendingOrderCount: () => ({ pendingOrderCount: 0, reload: () => {} }),
}));
vi.mock("@/components/enrollment/useMyEnrollment", () => ({
  useMyEnrollment: () => ({}),
}));
vi.mock("@/components/enrollment/SelfAssignPrompt", () => ({
  default: () => null,
}));
vi.mock("@/components/mypage/MyServicesTab", () => ({
  default: () => <p>서비스 본문</p>,
}));
vi.mock("@/components/mypage/parent/ChildrenTab", () => ({
  default: () => <p>자녀 본문</p>,
}));
vi.mock("@/components/mypage/PaymentsTab", () => ({
  default: () => <p>결제 본문</p>,
}));
vi.mock("@/components/mypage/parent/ParentPaymentsTab", () => ({
  default: () => <p>결제 본문</p>,
}));
vi.mock("@/components/mypage/CouponsTab", () => ({
  default: () => <p>쿠폰 본문</p>,
}));

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <MyPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const PAY = /신청 내역|결제 내역|쿠폰/;

afterEach(() => {
  state.premium = true;
});

describe("프리미엄 마이페이지(MY-006)", () => {
  it.each([
    ["student", "payments", "서비스 본문"],
    ["student", "coupons", "서비스 본문"],
    ["parent", "payments", "자녀 본문"],
    ["parent", "coupons", "자녀 본문"],
  ])("%s 가 ?tab=%s 를 직접 쳐도 첫 탭이 열린다", (memberType, tab, body) => {
    state.memberType = memberType;
    const { container } = renderAt(`/mypage?tab=${tab}`);

    expect(screen.getByText(body)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: PAY })).not.toBeInTheDocument();
    expect(
      container.querySelector(
        'a[href*="winningedu"], a[href^="/pricing"], a[href^="/checkout"]',
      ),
    ).toBeNull();
  });

  it.each(["student", "parent"])(
    "본 사이트의 %s 마이페이지에는 결제와 쿠폰 탭이 그대로 있다",
    (memberType) => {
      state.premium = false;
      state.memberType = memberType;
      renderAt("/mypage?tab=payments");

      expect(screen.getByText("결제 본문")).toBeInTheDocument();
      expect(screen.getAllByRole("link", { name: PAY })).toHaveLength(2);
    },
  );
});
