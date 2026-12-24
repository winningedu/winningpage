// 프리미엄 마이페이지(MY-006): 결제와 쿠폰 탭이 없고 그 주소를 직접 쳐도 열리지 않는다.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import MyPage from "@/pages/MyPage";

const state = vi.hoisted(() => ({ premium: true, memberType: "student" }));
// 실제 사이트 값을 쓴다. 탭 본문이 어떤 스위치를 읽어도 프리미엄과 같게 그린다.
vi.mock("@/config/site", async () => {
  const { resolveSiteConfig } = await import("@winning/core/sites/sites.js");
  return {
    get site() {
      return resolveSiteConfig("winning", state.premium);
    },
  };
});
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "u1", session: { user: { id: "u1" } } }),
}));
vi.mock("@/lib/diagnosisAccess", () => ({
  checkDiagnosisAccess: async () => ({ allowed: true }),
}));
vi.mock("@/lib/diagnosisReportQueries", () => ({
  listDiagnosisReports: async () => [],
}));
// 이용 중인 콜멘토와 끝난 수행평가. 두 곳 모두 프리미엄에 없는 화면으로 가는 단추가 붙던 카드다.
vi.mock("@/lib/http/client", async (importOriginal) => {
  const grant = (program_key: string, expires_at: string) => ({
    id: program_key,
    program_key,
    granted_sessions: 1,
    granted_months: null,
    starts_at: "2026-01-01T00:00:00Z",
    expires_at,
    first_accessed_at: null,
  });
  const grants = [
    grant("mentor", "2099-01-01T00:00:00Z"),
    grant("suhaeng", "2026-02-01T00:00:00Z"),
  ];
  return {
    ...(await importOriginal<typeof import("@/lib/http/client")>()),
    api: {
      get: () => ({
        json: async (schema: { parse: (value: unknown) => unknown }) =>
          schema.parse({ grants, ledger: [] }),
      }),
    },
  };
});
vi.mock("@/lib/mypage/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mypage/hooks")>()),
  useMyChildren: () => ({
    isError: false,
    data: {
      items: [
        {
          link_id: "l1",
          student_profile_id: "child-1",
          link_status: "approved",
          linked_at: null,
          student_name: "첫째",
          school_type: null,
          school_name: null,
          services: [
            {
              program_key: "diagnose",
              program_name: "학습진단",
              remaining: null,
              unlimited_period: null,
              expires_at: null,
            },
          ],
        },
      ],
    },
  }),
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
    ["student", "payments", "위닝 콜멘토"],
    ["student", "coupons", "위닝 콜멘토"],
    ["parent", "payments", "첫째"],
    ["parent", "coupons", "첫째"],
  ])(
    "%s 가 ?tab=%s 를 직접 쳐도 첫 탭이 열린다",
    async (memberType, tab, body) => {
      state.memberType = memberType;
      const { container } = renderAt(`/mypage?tab=${tab}`);

      expect(
        await screen.findByText(body, { exact: false }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: PAY })).not.toBeInTheDocument();
      expect(
        container.querySelector(
          'a[href*="winningedu"], a[href^="/pricing"], a[href^="/checkout"], a[href^="/services"]',
        ),
      ).toBeNull();
    },
  );

  it("학부모의 자녀 카드는 사이트 안의 자녀 리포트로 간다", () => {
    state.memberType = "parent";
    renderAt("/mypage");

    expect(screen.getByRole("link", { name: /리포트 보기/ })).toHaveAttribute(
      "href",
      "/mypage/children/child-1/report/diagnosis",
    );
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
