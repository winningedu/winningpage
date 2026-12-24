// 마이페이지의 학적 두 조각(입력 안내, 내 정보 학년/반/번호 행)은 학적을 한 번만 읽어 같이 쓴다(사 #109, #110).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubApi } from "@/components/enrollment/testUtils";
import MyPage from "@/pages/MyPage";

const siteMock = vi.hoisted(() => ({ key: "winning", premiumSite: false }));
vi.mock("@/config/site", () => ({
  site: {
    get key() {
      return siteMock.key;
    },
    features: {
      studentEnrollment: true,
      get coupons() {
        return siteMock.key === "winning";
      },
      get premiumSite() {
        return siteMock.premiumSite;
      },
    },
    company: { kakaoChannelUrl: "https://pf.kakao.com/_test" },
  },
}));

let mockProfile: Record<string, unknown> = {
  id: "student-1",
  name: "학생",
  member_type: "student",
};
vi.mock("@/pages/mypage/useMyPageProfile", () => ({
  useMyPageProfile: () => ({
    user: { id: "student-1", email: "s@example.com" },
    profile: mockProfile,
    loading: false,
  }),
}));
vi.mock("@/pages/mypage/useMyPageOrders", () => ({
  useMyPageOrders: () => ({ orders: [], refunds: [], reload: () => {} }),
}));
vi.mock("@/pages/mypage/usePendingOrderCount", () => ({
  usePendingOrderCount: () => ({ pendingOrderCount: 0, reload: () => {} }),
}));

// 프로필 탭이 읽는 supabase 호출은 모두 빈 결과로 답한다.
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "limit"]) {
    chain[m] = () => chain;
  }
  chain.maybeSingle = async () => ({ data: null, error: null });
  return {
    supabase: {
      from: () => chain,
      rpc: async () => ({ data: null, error: null }),
      auth: {
        getSession: async () => ({
          data: {
            session: { access_token: "t", user: { id: "student-1" } },
          },
        }),
        // JoinTenantModal 이 불러오는 queryClient 가 모듈 로드 때 구독한다.
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe: () => {} } },
        }),
      },
    },
  };
});

const me = (className: string | null, number: number | null) => ({
  orgType: "학교",
  isCatchAll: false,
  isPremium: false,
  enrollment: {
    schoolYear: 2026,
    grade: "고3",
    groupName: null,
    className,
    number,
  },
  pending: null,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  mockProfile = { id: "student-1", name: "학생", member_type: "student" };
});

describe("MyPage 학적", () => {
  it("학적을 한 번만 읽고, 반과 번호를 입력하면 내 정보 행도 새 반으로 바뀐다", async () => {
    const calls = stubApi({
      "GET /api/enrollment/me": [
        { body: me(null, null) },
        { body: me("5", 12) },
      ],
      "POST /api/enrollment/self-assign": {
        body: { enrollmentId: "e-1", classId: "c-1", version: 1 },
      },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/mypage?tab=profile"]}>
          <MyPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("고3 미배정")).toBeInTheDocument();
    expect(
      calls.filter((c) => c.key === "GET /api/enrollment/me"),
    ).toHaveLength(1);

    fireEvent.change(screen.getByLabelText("반"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("번호"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(screen.getByText("고3 5반 12번")).toBeInTheDocument(),
    );
  });
});

describe("MyPage 회원 유형별 탭", () => {
  function renderMyPage() {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/mypage?tab=profile"]}>
          <MyPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it("위닝은 학생과 학부모에게 쿠폰 탭이 있고 스쿨멘토에는 없다 (CPN-02#4.17)", () => {
    for (const memberType of ["student", "parent"]) {
      for (const [key, count] of [
        ["winning", 1],
        ["schoolmentor", 0],
      ] as const) {
        siteMock.key = key;
        mockProfile = { id: "u1", name: "회원", member_type: memberType };
        const view = renderMyPage();

        expect(screen.queryAllByRole("link", { name: "쿠폰" })).toHaveLength(
          count,
        );
        view.unmount();
      }
    }
    siteMock.key = "winning";
  });

  it("학부모는 자녀 등록 및 수정 탭을 본다", () => {
    mockProfile = { id: "p1", name: "학부모", member_type: "parent" };
    renderMyPage();

    expect(screen.getAllByText(/자녀 등록 및 수정/).length).toBeGreaterThan(0);
  });

  it("학부모만 학습진단 시작 버튼을 보고, 누르면 학습진단으로 간다", () => {
    const student = renderMyPage();
    expect(
      screen.queryByRole("button", { name: "학습진단 시작하기" }),
    ).not.toBeInTheDocument();
    student.unmount();

    mockProfile = { id: "p1", name: "학부모", member_type: "parent" };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/mypage"]}>
          <Routes>
            <Route path="/mypage" element={<MyPage />} />
            <Route
              path="/services/learning-diagnosis"
              element={<p>학습진단 소개</p>}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "학습진단 시작하기" }));

    expect(screen.getByText("학습진단 소개")).toBeInTheDocument();
  });

  it("학부모만 결과 리포트 보기 버튼을 보고, 누르면 본인 리포트 목록으로 간다", () => {
    const student = renderMyPage();
    expect(
      screen.queryByRole("button", { name: "결과 리포트 보기" }),
    ).not.toBeInTheDocument();
    student.unmount();

    mockProfile = { id: "p1", name: "학부모", member_type: "parent" };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/mypage"]}>
          <Routes>
            <Route path="/mypage" element={<MyPage />} />
            <Route
              path="/mypage/report/diagnosis"
              element={<p>본인 리포트 목록</p>}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "결과 리포트 보기" }));

    expect(screen.getByText("본인 리포트 목록")).toBeInTheDocument();
  });

  it("member_type이 parent여도 관리자는 학부모 탭을 보지 않는다", () => {
    mockProfile = {
      id: "a1",
      name: "관리자",
      member_type: "parent",
      role: "admin",
    };
    renderMyPage();

    expect(screen.queryByText(/자녀 등록 및 수정/)).not.toBeInTheDocument();
  });
});

describe("MyPage 카카오톡 상담 단추(NOTI-006)", () => {
  afterEach(() => {
    siteMock.premiumSite = false;
  });

  it.each([
    ["프리미엄 사이트 학생", true, "student", 0],
    ["프리미엄 사이트 학부모", true, "parent", 1],
    ["본 사이트 학생", false, "student", 1],
  ])("%s", (_label, premiumSite, memberType, count) => {
    siteMock.premiumSite = premiumSite;
    mockProfile = { id: "u1", name: "회원", member_type: memberType };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/mypage?tab=profile"]}>
          <MyPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      screen.queryAllByRole("link", { name: "카카오톡 상담하기" }),
    ).toHaveLength(count);
  });
});
