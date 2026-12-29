import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { site } from "@/config/site";
import { ENTRY_A } from "@/lib/premium-entry/entry.testkit";
import Header from "@/premium/Header";

const state = vi.hoisted(() => ({
  signedIn: false,
  profile: undefined as
    | { name: string; member_type: string | null; role: string }
    | undefined,
}));
const signOut = vi.hoisted(() => vi.fn(async () => {}));
const replace = vi.fn();

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: state.signedIn ? { user: { id: "u1" } } : null,
    isReady: true,
  }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({ data: state.profile }),
}));
vi.mock("@/lib/signOutLocally", () => ({ signOutLocally: signOut }));

function renderHeader() {
  render(
    <MemoryRouter>
      <Header />
    </MemoryRouter>,
  );
}

async function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: "내 메뉴" }));
  return within(await screen.findByRole("dialog", { name: "내 메뉴" }));
}

const consultant = () => screen.queryByRole("link", { name: /^컨설턴트/ });

const baseSiteName = site.siteName;
beforeAll(() => {
  site.siteName = "위닝에듀 프리미엄";
});
afterAll(() => {
  site.siteName = baseSiteName;
});

beforeEach(() => {
  state.signedIn = false;
  state.profile = undefined;
  signOut.mockClear();
  replace.mockClear();
  vi.stubGlobal("location", { ...window.location, replace });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("프리미엄 헤더(COM-013)", () => {
  it("사이트 이름과 '학생', '컨설턴트' 순서의 버튼이 있고 다른 단추는 없다", () => {
    renderHeader();
    expect(
      screen.getByRole("link", { name: /위닝에듀 프리미엄/ }),
    ).toHaveAttribute("href", "/");
    const student = screen.getByRole("link", { name: "학생" });
    expect(student).toHaveAttribute("href", "/login");
    expect(consultant()).toHaveTextContent(/^컨설턴트$/);
    expect(consultant()).toHaveAttribute("href", "/teacher");
    expect(
      student.compareDocumentPosition(consultant() as Node) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByText(/관리자|알림함|공부시간|타이머/)).toBeNull();
  });

  it("컨설턴트로 로그인하면 이름이 '컨설턴트 관리'로 바뀐다", () => {
    state.signedIn = true;
    state.profile = { name: "박지훈", member_type: "teacher", role: "user" };
    renderHeader();
    expect(consultant()).toHaveTextContent("컨설턴트 관리");
    expect(consultant()).toHaveAttribute("href", "/teacher");
    expect(screen.queryByRole("link", { name: "학생" })).toBeNull();
  });

  it.each([
    ["학생", "student", "user"],
    ["학부모", "parent", "user"],
    ["본사 관리자", null, "admin"],
  ])("%s 로그인 중에는 컨설턴트 버튼이 없다", (_n, member_type, role) => {
    state.signedIn = true;
    state.profile = { name: "김위닝", member_type, role };
    renderHeader();
    expect(consultant()).toBeNull();
    expect(screen.getByRole("link", { name: "김위닝님" })).toHaveAttribute(
      "href",
      "/mypage",
    );
  });

  it("로그인하면 알림함으로 가는 링크가 있다", () => {
    state.signedIn = true;
    renderHeader();
    expect(screen.getByRole("link", { name: "알림함" })).toHaveAttribute(
      "href",
      "/premium/notifications",
    );
  });

  it("프로필을 읽는 동안에도 컨설턴트 버튼이 없다", () => {
    state.signedIn = true;
    renderHeader();
    expect(consultant()).toBeNull();
    expect(
      screen.getByRole("button", { name: "로그아웃" }),
    ).toBeInTheDocument();
  });

  it("로그아웃하면 세션을 지우고 로그인 화면으로 간다(COM-011)", async () => {
    state.signedIn = true;
    renderHeader();
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

describe("휴대폰의 '내 메뉴'", () => {
  it("누르면 이름 링크와 로그아웃이 나온다", async () => {
    state.signedIn = true;
    state.profile = { name: "김위닝", member_type: "student", role: "user" };
    renderHeader();
    const menu = await openMenu();

    expect(menu.getByRole("link", { name: "김위닝님" })).toHaveAttribute(
      "href",
      "/mypage",
    );
    expect(menu.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  });

  it("메뉴의 로그아웃을 누르면 로그인 화면으로 간다", async () => {
    state.signedIn = true;
    renderHeader();
    const menu = await openMenu();
    fireEvent.click(menu.getByRole("button", { name: "로그아웃" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("이름을 누르면 메뉴가 닫힌다", async () => {
    state.signedIn = true;
    state.profile = { name: "김위닝", member_type: "student", role: "user" };
    renderHeader();
    const menu = await openMenu();
    fireEvent.click(menu.getByRole("link", { name: "김위닝님" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("학생 계정 진입 중의 프리미엄 헤더", () => {
  afterEach(() => sessionStorage.clear());

  it("컨설턴트 이름을 감추고 로그아웃은 남긴다", () => {
    state.signedIn = true;
    state.profile = { name: "박담임", member_type: "teacher", role: "user" };
    sessionStorage.setItem("premium-entry", JSON.stringify(ENTRY_A));
    renderHeader();

    expect(screen.queryByText(/박담임/)).toBeNull();
    expect(screen.queryByRole("link", { name: "알림함" })).toBeNull();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeTruthy();
  });

  it("'내 메뉴'에도 이름이 없고 로그아웃만 있다", async () => {
    state.signedIn = true;
    state.profile = { name: "박담임", member_type: "teacher", role: "user" };
    sessionStorage.setItem("premium-entry", JSON.stringify(ENTRY_A));
    renderHeader();
    const menu = await openMenu();

    expect(menu.queryByRole("link")).toBeNull();
    expect(menu.getByRole("button", { name: "로그아웃" })).toBeTruthy();
  });
});
