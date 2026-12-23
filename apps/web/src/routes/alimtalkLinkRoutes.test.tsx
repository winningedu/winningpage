import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { RouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { parseReportId } from "@/routes/alimtalkLinkRoutes";

// reportId 변수값 파서 회귀 테스트(QA 시트 행210) — 구 형식(기간키만)과 신 형식
// (기간키.학생profile id)을 둘 다 받아야 한다. 발신 파이프라인이 바뀌어도 이미
// 발송된 과거 알림톡(구 형식)의 링크는 계속 유효해야 하기 때문이다.
describe("parseReportId", () => {
  it("빈 값은 둘 다 undefined로 접는다", () => {
    expect(parseReportId(undefined)).toEqual({
      at: undefined,
      studentProfileId: undefined,
    });
    expect(parseReportId("")).toEqual({
      at: undefined,
      studentProfileId: undefined,
    });
  });

  it("구 형식(주간, '.' 없음)은 전체를 at으로 본다", () => {
    expect(parseReportId("2026-08-17")).toEqual({
      at: "2026-08-17",
      studentProfileId: undefined,
    });
  });

  it("구 형식(월간, '.' 없음)은 전체를 at으로 본다", () => {
    expect(parseReportId("2026-08")).toEqual({
      at: "2026-08",
      studentProfileId: undefined,
    });
  });

  it("신 형식(주간.학생id)은 첫 '.'로 나눈다", () => {
    expect(
      parseReportId("2026-08-17.3f2a9c1e-aaaa-bbbb-cccc-000000000000"),
    ).toEqual({
      at: "2026-08-17",
      studentProfileId: "3f2a9c1e-aaaa-bbbb-cccc-000000000000",
    });
  });

  it("신 형식(월간.학생id)은 첫 '.'로 나눈다", () => {
    expect(parseReportId("2026-08.3f2a9c1e-uuid")).toEqual({
      at: "2026-08",
      studentProfileId: "3f2a9c1e-uuid",
    });
  });

  it("'.'로 시작하면 at은 undefined, studentProfileId만 남는다", () => {
    expect(parseReportId(".3f2a9c1e-uuid")).toEqual({
      at: undefined,
      studentProfileId: "3f2a9c1e-uuid",
    });
  });

  it("'.'로 끝나면 studentProfileId는 undefined, at만 남는다", () => {
    expect(parseReportId("2026-08-17.")).toEqual({
      at: "2026-08-17",
      studentProfileId: undefined,
    });
  });

  it("'.' 하나뿐이면 둘 다 undefined", () => {
    expect(parseReportId(".")).toEqual({
      at: undefined,
      studentProfileId: undefined,
    });
  });

  it("신 형식(주간_학생id, '_' 구분자)도 첫 구분자로 나눈다", () => {
    expect(
      parseReportId("2026-08-17_3f2a9c1e-aaaa-bbbb-cccc-000000000000"),
    ).toEqual({
      at: "2026-08-17",
      studentProfileId: "3f2a9c1e-aaaa-bbbb-cccc-000000000000",
    });
  });

  it("신 형식(월간_학생id, '_' 구분자)도 첫 구분자로 나눈다", () => {
    expect(parseReportId("2026-08_3f2a9c1e-uuid")).toEqual({
      at: "2026-08",
      studentProfileId: "3f2a9c1e-uuid",
    });
  });

  it("쓰레기값(공백·특수문자)도 첫 '.' 기준으로 그대로 나눈다", () => {
    expect(parseReportId("garbage value")).toEqual({
      at: "garbage value",
      studentProfileId: undefined,
    });
    expect(parseReportId("a.b.c")).toEqual({
      at: "a",
      studentProfileId: "b.c",
    });
  });
});

// 자녀 2명 이상일 때 뜨는 선택 화면 렌더 테스트(QA 시트 행210). useMemberType과
// fn_parent_children RPC를 모두 스텁해 실제 세션/네트워크 없이 그린다
// (Header.test.tsx의 관례를 따른다).
const memberState = vi.hoisted(() => ({
  loading: false,
  current: { userId: "parent-1", memberType: "parent", kind: "parent" } as {
    userId: string | null;
    memberType: string | null;
    kind: string | null;
  },
  childrenRead: vi.fn(),
}));
vi.mock("@/hooks/useMemberType", () => ({
  useMemberType: () => ({
    loading: memberState.loading,
    ...memberState.current,
    error: null,
    refetch: () => {},
  }),
}));

// 세션은 AuthProvider 가 이미 들고 있다. 자녀 읽기는 이 userId 만으로 시작한다.
vi.mock("@/context/AuthProvider", () => ({
  useAuthOptional: () => ({ userId: memberState.current.userId }),
}));

// 자녀 목록은 GET /api/mypage/children 로 읽는다.
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (path: string) => ({
      json: async () => {
        memberState.childrenRead(path);
        return {
          items: [
            {
              link_id: "l-a",
              student_profile_id: "child-a",
              student_name: "김민준",
              link_status: "approved",
              linked_at: null,
              school_type: null,
              school_name: null,
              services: [],
            },
            {
              link_id: "l-b",
              student_profile_id: "child-b",
              student_name: "김서연",
              link_status: "approved",
              linked_at: null,
              school_type: null,
              school_name: null,
              services: [],
            },
            {
              link_id: "l-c",
              student_profile_id: "child-c",
              student_name: "대기중",
              link_status: "pending",
              linked_at: null,
              school_type: null,
              school_name: null,
              services: [],
            },
          ],
        };
      },
    }),
  },
}));

function renderRouter(router: Parameters<typeof RouterProvider>[0]["router"]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("GoalReportRedirect 자녀 선택 화면", () => {
  it("자녀가 2명이면 이름 링크 2개를 그리고 period·at을 쿼리로 유지한다", async () => {
    const { default: alimtalkLinkRoutes } = await import(
      "@/routes/alimtalkLinkRoutes"
    );
    const { createMemoryRouter } = await import("react-router");

    const router = createMemoryRouter(alimtalkLinkRoutes, {
      initialEntries: ["/services/goal/reports/weekly/2026-08-17"],
    });

    renderRouter(router);

    // 링크 접근성 이름은 자녀 이름 + "리포트 보기 →" 전체다(두 span이 한
    // <a> 안에 있어서다) — 자녀 이름을 포함하는지로 느슨하게 매칭한다.
    const linkA = await screen.findByRole("link", { name: /김민준/ });
    const linkB = await screen.findByRole("link", { name: /김서연/ });

    expect(linkA).toHaveAttribute(
      "href",
      "/mypage/children/child-a/report?period=weekly&at=2026-08-17",
    );
    expect(linkB).toHaveAttribute(
      "href",
      "/mypage/children/child-b/report?period=weekly&at=2026-08-17",
    );
  });
});

describe("GoalReportRedirect 자녀 읽기 시작", () => {
  it("회원 유형 확인이 끝나기 전에 GET /api/mypage/children 을 이미 보낸다", async () => {
    memberState.loading = true;
    memberState.childrenRead.mockClear();
    const { default: alimtalkLinkRoutes } = await import(
      "@/routes/alimtalkLinkRoutes"
    );
    const { createMemoryRouter } = await import("react-router");
    const router = createMemoryRouter(alimtalkLinkRoutes, {
      initialEntries: ["/services/goal/reports/weekly/2026-08-17"],
    });

    renderRouter(router);

    await vi.waitFor(() =>
      expect(memberState.childrenRead).toHaveBeenCalledWith("mypage/children"),
    );
    memberState.loading = false;
  });
});

describe("GoalReportRedirect 비학부모", () => {
  async function renderAt(path: string) {
    const { default: alimtalkLinkRoutes } = await import(
      "@/routes/alimtalkLinkRoutes"
    );
    const { createMemoryRouter } = await import("react-router");
    const router = createMemoryRouter(
      [
        ...alimtalkLinkRoutes,
        { path: "/login", element: <p>로그인 화면</p> },
        { path: "/app/goal/reports/growth", element: <p>성장 리포트 화면</p> },
      ],
      { initialEntries: [path] },
    );
    renderRouter(router);
  }

  it("로그인했지만 유형이 비어 있으면 로그인으로 보내지 않고 학생 경로로 간다", async () => {
    memberState.current = { userId: "u-unset", memberType: "", kind: "unset" };
    await renderAt("/services/goal/reports/weekly/2026-08-17");

    expect(await screen.findByText("성장 리포트 화면")).toBeInTheDocument();
  });

  it("비로그인이면 로그인으로 보낸다", async () => {
    memberState.current = { userId: null, memberType: null, kind: null };
    await renderAt("/services/goal/reports/weekly/2026-08-17");

    expect(await screen.findByText("로그인 화면")).toBeInTheDocument();
  });
});
