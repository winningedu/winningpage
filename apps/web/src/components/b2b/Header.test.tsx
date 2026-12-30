import "@testing-library/jest-dom/vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, type RouteObject } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Header from "@/components/b2b/Header";
import { NAV_LEFT } from "@/components/b2b/navGrid";
import { ENTRY_A } from "@/lib/premium-entry/entry.testkit";
import { CONSOLE_BASE } from "@/pages/console/menu";
import { homeroomMe, problem, stubApi } from "@/pages/console/testUtils";
import teacherConsoleRoutes from "@/routes/teacherConsoleRoutes";

vi.mock("@/hooks/useNavGroups", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useNavGroups")>();
  return {
    ...actual,
    useNavGroups: () => [
      {
        title: "목표성장서비스",
        to: "/services",
        items: [{ label: "학습진단", to: "/services/learning-diagnosis" }],
      },
      { title: "이용신청", to: "/apply", items: [] },
    ],
  };
});

const mockUseAuth = vi.fn();
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/config/site", () => ({
  site: {
    brandName: "스쿨멘토",
    logo: { horizontal: "/images/schoolmentor-logo-horizontal.png" },
    // 콘솔 리포트 보기가 import 하는 성장설계 리포트 본문이 불러올 때 문구 규칙을 읽는다.
    features: { stripWinningPrefix: true },
  },
}));

const mockSignOut = vi.fn(async () => ({ error: null }));

beforeEach(() => {
  stubAccountApi();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function meBody(name: string, role: string) {
  return {
    ...homeroomMe,
    teacher: { id: "teacher-1", loginId: null, name, role },
  };
}

vi.mock("@/hooks/useSignupEnabled", () => ({
  useSignupEnabled: () => true,
}));

let mockProfileRow: Record<string, unknown> | null = null;
let mockTenantRows: { id: string; name: string }[] = [];

// 프로필과 소속은 서버 라우트로 읽는다. 나머지 경로는 테스트가 넘긴 것만 답한다.
function stubAccountApi(routes: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({
    "GET /api/mypage/header-profile": () => ({
      body: {
        profile: mockProfileRow && { username: null, ...mockProfileRow },
      },
    }),
    "GET /api/mypage/tenant": () => ({
      body: {
        tenant: mockTenantRows[0] ? { name: mockTenantRows[0].name } : null,
      },
    }),
    ...routes,
  });
}
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      signOut: (...args: unknown[]) => mockSignOut(...(args as [])),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

function renderHeader(props: { showHome?: boolean } = {}) {
  return render(
    <MemoryRouter>
      <Header {...props} />
    </MemoryRouter>,
  );
}

describe("b2b Header 게스트 상태", () => {
  it("로그인과 선생님 버튼이 /login 으로 가고 회원가입은 없다", () => {
    mockUseAuth.mockReturnValue({ session: null, user: null, isReady: true });
    renderHeader();

    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(screen.getByRole("link", { name: "선생님" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(screen.queryByText("회원가입")).not.toBeInTheDocument();
  });
});

describe("b2b Header 메가 메뉴", () => {
  it("하위 항목이 있는 그룹만 알약으로 보이고, 올리면 항목만 있는 패널이 열린다", () => {
    mockUseAuth.mockReturnValue({ session: null, user: null, isReady: true });
    renderHeader();

    expect(screen.queryByText("이용신청")).not.toBeInTheDocument();
    expect(screen.queryByText("학습진단")).not.toBeInTheDocument();

    fireEvent.mouseEnter(
      screen.getByRole("button", { name: "목표성장서비스" }),
    );

    expect(screen.getByRole("link", { name: "학습진단" })).toHaveAttribute(
      "href",
      "/services/learning-diagnosis",
    );
    expect(screen.queryByText("MY페이지")).not.toBeInTheDocument();
    expect(screen.queryByText("로그인하기")).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("학습진단")).not.toBeInTheDocument();
  });
});

describe("b2b Header 학생 상태", () => {
  it("이름 링크, 수능 D-day, 학교 칩, 로그아웃을 보여 주고 로그인 버튼은 없다", async () => {
    mockProfileRow = {
      id: "u1",
      email: "s@test.com",
      name: "홍길동",
      member_type: "student",
      role: "user",
    };
    mockTenantRows = [{ id: "t1", name: "세종고등학교" }];
    mockUseAuth.mockReturnValue({
      session: { user: { id: "u1", email: "s@test.com" } },
      user: { id: "u1", email: "s@test.com" },
      isReady: true,
    });
    renderHeader();

    const nameLink = await screen.findByRole("link", {
      name: "홍길동 님 학생회원",
    });
    expect(nameLink).toHaveAttribute("href", "/mypage");
    expect(await screen.findByText("세종고등학교")).toBeInTheDocument();
    expect(screen.getByText(/^수능 D/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "로그아웃" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "로그인" }),
    ).not.toBeInTheDocument();
  });
});

describe("b2b Header 선생님 상태", () => {
  it("이름과 역할, 기관 칩, 선생님 화면 링크, 로그아웃을 보여 주고 D-day와 마이페이지는 없다", async () => {
    mockProfileRow = {
      id: "u2",
      email: "t@test.com",
      name: "박지훈",
      member_type: "teacher",
      role: "user",
    };
    stubAccountApi({
      "GET /api/console/me": { body: meBody("박지훈", "homeroom") },
    });
    mockUseAuth.mockReturnValue({
      session: { user: { id: "u2", email: "t@test.com" } },
      user: { id: "u2", email: "t@test.com" },
      isReady: true,
    });
    renderHeader();

    expect(
      await screen.findByText("박지훈 선생님 담임 선생님"),
    ).toBeInTheDocument();
    expect(screen.getByText("한빛고등학교")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "선생님 화면" })).toHaveAttribute(
      "href",
      CONSOLE_BASE,
    );
    expect(
      screen.getByRole("button", { name: "로그아웃" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^수능 D/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /마이페이지/ }),
    ).not.toBeInTheDocument();
  });

  it("전체 관리자 역할은 전체 관리자로 표시한다", async () => {
    mockProfileRow = {
      id: "u2",
      email: "t@test.com",
      name: "최민수",
      member_type: "teacher",
      role: "user",
    };
    stubAccountApi({
      "GET /api/console/me": { body: meBody("최민수", "school_admin") },
    });
    mockUseAuth.mockReturnValue({
      session: { user: { id: "u2", email: "t@test.com" } },
      user: { id: "u2", email: "t@test.com" },
      isReady: true,
    });
    renderHeader();

    expect(
      await screen.findByText("최민수 선생님 전체 관리자"),
    ).toBeInTheDocument();
  });

  it("선생님 화면 링크가 가리키는 경로는 콘솔 라우트의 인덱스로 등록돼 있다(캐치올 아님)", async () => {
    mockProfileRow = {
      id: "u2",
      email: "t@test.com",
      name: "박지훈",
      member_type: "teacher",
      role: "user",
    };
    stubAccountApi({
      "GET /api/console/me": { body: meBody("박지훈", "homeroom") },
    });
    mockUseAuth.mockReturnValue({
      session: { user: { id: "u2", email: "t@test.com" } },
      user: { id: "u2", email: "t@test.com" },
      isReady: true,
    });
    renderHeader();
    const href = (
      await screen.findByRole("link", { name: "선생님 화면" })
    ).getAttribute("href");

    const consoleRoot = teacherConsoleRoutes.find((r) => r.path === href);
    const hasIndex = (routes: RouteObject[] = []): boolean =>
      routes.some((r) => r.index === true || hasIndex(r.children));
    expect(consoleRoot).toBeDefined();
    expect(hasIndex(consoleRoot?.children)).toBe(true);
  });
});

describe("b2b Header 선생님 조회 실패와 로그아웃", () => {
  it("콘솔 조회가 403이면 학생이 아닌 이름 칩만 보이고(D-day, 선생님 화면 없음), 로그아웃은 세션만 끊는다", async () => {
    mockProfileRow = {
      id: "u3",
      email: "x@test.com",
      name: "김교사",
      member_type: "teacher",
      role: "user",
    };
    mockTenantRows = [];
    stubAccountApi({
      "GET /api/console/me": problem(
        403,
        "NOT_CONSOLE",
        "선생님 화면 권한이 없습니다.",
      ),
    });
    mockUseAuth.mockReturnValue({
      session: { user: { id: "u3", email: "x@test.com" } },
      user: { id: "u3", email: "x@test.com" },
      isReady: true,
    });
    renderHeader();

    expect(
      await screen.findByRole("link", { name: "김교사 님 선생님" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^수능 D/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "선생님 화면" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    await waitFor(() =>
      expect(mockSignOut).toHaveBeenCalledWith({ scope: "local" }),
    );
  });
});

describe("b2b Header 멘토회원", () => {
  it("멘토회원은 콘솔을 조회하지 않고 수능 D-day 없이 이름 칩만 보인다", async () => {
    const calls = stubAccountApi();
    await renderAs({ member_type: "mentor", role: "user" });

    expect(calls.filter((c) => c.key.includes("/api/console/me"))).toEqual([]);
    expect(screen.queryByText(/^수능 D/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "선생님 화면" }),
    ).not.toBeInTheDocument();
  });
});

describe("b2b Header 드로어 연결", () => {
  it("게스트가 햄버거를 누르면 드로어 하단에 로그인과 선생님이 있고 회원가입은 없다", async () => {
    mockUseAuth.mockReturnValue({ session: null, user: null, isReady: true });
    renderHeader();

    fireEvent.click(screen.getByRole("button", { name: "전체 메뉴 열기" }));

    const drawer = await screen.findByRole("dialog");
    expect(
      within(drawer).getByRole("link", { name: "선생님" }),
    ).toHaveAttribute("href", "/login");
    expect(within(drawer).queryByText("회원가입")).not.toBeInTheDocument();
  });
});

function loginAs(profile: { member_type: string; role: string }) {
  mockProfileRow = {
    id: "u9",
    email: "m@test.com",
    name: "최관리",
    ...profile,
  };
  mockTenantRows = [];
  mockUseAuth.mockReturnValue({
    session: { user: { id: "u9", email: "m@test.com" } },
    user: { id: "u9", email: "m@test.com" },
    isReady: true,
  });
}

async function renderAs(profile: { member_type: string; role: string }) {
  loginAs(profile);
  renderHeader();
  await screen.findByRole("link", { name: /최관리 님/ });
}

async function openDrawer() {
  fireEvent.click(screen.getByRole("button", { name: "전체 메뉴 열기" }));
  return within(await screen.findByRole("dialog"));
}

describe("b2b Header MY 메뉴 역할", () => {
  it("관리자는 드로어에서 관리자 메뉴 링크로 /admin 에 갈 수 있다", async () => {
    await renderAs({ member_type: "student", role: "admin" });

    const drawer = await openDrawer();

    expect(drawer.getByRole("link", { name: "관리자 메뉴" })).toHaveAttribute(
      "href",
      "/admin",
    );
  });

  it("학부모는 드로어에서 자녀 등록 및 수정을 보고 나의 서비스는 보지 못한다", async () => {
    await renderAs({ member_type: "parent", role: "user" });

    const drawer = await openDrawer();

    expect(
      drawer.getByRole("link", { name: "자녀 등록 및 수정" }),
    ).toHaveAttribute("href", "/mypage?tab=children");
    expect(
      drawer.queryByRole("link", { name: "나의 서비스" }),
    ).not.toBeInTheDocument();
  });

  it("학생은 드로어에서 관리자 메뉴를 보지 못한다", async () => {
    await renderAs({ member_type: "student", role: "user" });

    const drawer = await openDrawer();

    expect(
      drawer.queryByRole("link", { name: "관리자 메뉴" }),
    ).not.toBeInTheDocument();
  });

  it("관리자는 데스크톱 계정 영역에 관리자 메뉴 링크가 있다", async () => {
    await renderAs({ member_type: "student", role: "admin" });

    expect(screen.getByRole("link", { name: "관리자 메뉴" })).toHaveAttribute(
      "href",
      "/admin",
    );
  });

  it("학생은 데스크톱 계정 영역에 관리자 메뉴 링크가 없다", async () => {
    await renderAs({ member_type: "student", role: "user" });

    expect(
      screen.queryByRole("link", { name: "관리자 메뉴" }),
    ).not.toBeInTheDocument();
  });
});

describe("b2b Header 계정 종류별 데스크톱 영역", () => {
  it("관리자는 수능 D-day 배지가 없고 로그아웃이 있다", async () => {
    await renderAs({ member_type: "student", role: "admin" });

    expect(screen.queryByText(/^수능 D/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "로그아웃" }),
    ).toBeInTheDocument();
  });

  it("관리자는 이름 칩과 관리자 메뉴 링크가 있다", async () => {
    await renderAs({ member_type: "student", role: "admin" });

    expect(screen.getByRole("link", { name: /최관리 님/ })).toHaveAttribute(
      "href",
      "/mypage",
    );
    expect(screen.getByRole("link", { name: "관리자 메뉴" })).toHaveAttribute(
      "href",
      "/admin",
    );
  });

  it("학부모는 학부모회원 이름 칩이 마이페이지로 가고 수능 D-day 배지는 없다", async () => {
    await renderAs({ member_type: "parent", role: "user" });

    expect(
      screen.getByRole("link", { name: "최관리 님 학부모회원" }),
    ).toHaveAttribute("href", "/mypage");
    expect(screen.queryByText(/^수능 D/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "로그아웃" }),
    ).toBeInTheDocument();
  });

  it("학생은 수능 D-day 배지가 있고 관리자 메뉴는 없다", async () => {
    await renderAs({ member_type: "student", role: "user" });

    expect(screen.getByText(/^수능 D/)).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "관리자 메뉴" }),
    ).not.toBeInTheDocument();
  });

  it("학부모와 관리자는 드로어에서도 로그인 상태로 보이고 수능 D-day는 학생에게만 있다", async () => {
    await renderAs({ member_type: "parent", role: "user" });

    const drawer = await openDrawer();

    expect(drawer.queryByText(/^수능 D/)).not.toBeInTheDocument();
    expect(drawer.getAllByText(/학부모회원/).length).toBeGreaterThan(0);
  });
});

describe("b2b Header 소속 칩", () => {
  it("칩은 120rem 이상에서만 보이고 메뉴 알약 시작점(NAV_LEFT) 앞에서 끝나도록 폭이 제한되며 말줄임과 title을 가진다", async () => {
    mockProfileRow = {
      id: "u1",
      email: "s@test.com",
      name: "홍길동",
      member_type: "student",
      role: "user",
    };
    mockTenantRows = [{ id: "t1", name: "위닝고등학교" }];
    mockUseAuth.mockReturnValue({
      session: { user: { id: "u1", email: "s@test.com" } },
      user: { id: "u1", email: "s@test.com" },
      isReady: true,
    });
    renderHeader();

    const chip = await screen.findByText("위닝고등학교");
    expect(chip).toHaveAttribute("title", "위닝고등학교");
    expect(chip).toHaveClass("min-w-0", "truncate");
    // jsdom은 clamp 안의 항 순서를 바꿔 직렬화하므로 기대값도 같은 방식으로 직렬화해 비교한다.
    const probe = document.createElement("div");
    probe.style.maxWidth = NAV_LEFT;
    expect(probe.style.maxWidth).not.toBe("");
    expect(chip.style.maxWidth).toContain(probe.style.maxWidth);
    // 폭 상한이 남기는 글자 자리가 1280px에서는 없고 1440px에서도 23px 남짓이라 120rem(1920px) 미만에서는 칩을 숨긴다.
    expect(chip).toHaveClass("hidden", "min-[120rem]:block");
    expect(chip).not.toHaveClass("nav:block");
  });
});

describe("b2b Header 메뉴 노출 기준", () => {
  it("메뉴 알약 줄은 위닝과 같은 nav(80rem)부터 보인다", () => {
    mockUseAuth.mockReturnValue({ session: null, user: null, isReady: true });
    renderHeader();

    const row = screen.getByRole("button", {
      name: "목표성장서비스",
    }).parentElement;

    expect(row).toHaveClass("hidden", "nav:flex");
    expect(row).not.toHaveClass("desktop:flex");
  });

  it("로그인 계정 영역은 nav부터 보인다", async () => {
    await renderAs({ member_type: "student", role: "user" });

    const area = screen.getByRole("button", { name: "로그아웃" }).parentElement;

    expect(area).toHaveClass("hidden", "nav:flex");
    expect(area).not.toHaveClass("desktop:flex");
  });

  it("선생님 계정 영역은 nav부터 보인다", async () => {
    loginAs({ member_type: "teacher", role: "user" });
    stubAccountApi({
      "GET /api/console/me": { body: meBody("최관리", "homeroom") },
    });
    renderHeader();

    const link = await screen.findByRole("link", { name: "선생님 화면" });

    expect(link.parentElement).toHaveClass("hidden", "nav:flex");
    expect(link.parentElement).not.toHaveClass("desktop:flex");
  });

  it("메가 패널을 감싸는 요소는 nav부터 보인다", () => {
    mockUseAuth.mockReturnValue({ session: null, user: null, isReady: true });
    renderHeader();
    fireEvent.mouseEnter(
      screen.getByRole("button", { name: "목표성장서비스" }),
    );

    const wrapper = screen.getByRole("banner").lastElementChild as HTMLElement;

    expect(
      within(wrapper).getByRole("link", { name: "학습진단" }),
    ).toBeVisible();
    expect(wrapper).toHaveClass("hidden", "nav:block");
    expect(wrapper).not.toHaveClass("desktop:block");
  });
});

describe("b2b Header 메인으로 버튼", () => {
  it("서비스 화면(showHome)에서는 전체 메뉴 버튼 바로 왼쪽에 메인(/)으로 가는 링크가 있다", () => {
    renderHeader({ showHome: true });
    const home = screen.getByRole("link", { name: "메인으로" });
    const menu = screen.getByRole("button", { name: "전체 메뉴 열기" });
    expect(home).toHaveAttribute("href", "/");
    expect(home.nextElementSibling).toBe(menu);
    expect(home.className).toBe(menu.className);
  });

  it("기본 화면에는 메인으로 버튼이 없다", () => {
    renderHeader();
    expect(screen.queryByRole("link", { name: "메인으로" })).toBeNull();
  });
});

describe("학생 계정 진입 중의 b2b Header", () => {
  afterEach(() => sessionStorage.clear());

  it("컨설턴트의 이름, 역할, 기관 대신 학생 이름을 보인다", async () => {
    const user = { id: "consultant-1", user_metadata: {} };
    mockUseAuth.mockReturnValue({ session: { user }, user, isReady: true });
    mockProfileRow = { name: "박담임", member_type: "teacher", role: "user" };
    mockTenantRows = [{ id: "t1", name: "위닝고" }];
    sessionStorage.setItem("premium-entry", JSON.stringify(ENTRY_A));
    renderHeader();

    expect((await screen.findByText(/가학생 님/)).closest("a")).toBeNull();
    expect(screen.queryByText(/박담임|선생님|위닝고/)).toBeNull();
  });
});
