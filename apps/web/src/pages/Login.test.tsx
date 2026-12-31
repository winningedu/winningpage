// Login.tsx 회귀 테스트 - 서버 로그인(스쿨멘토, 위닝에듀).
//
// @/config/site 와 @/lib/supabase 는 ResetPassword.test.tsx 관례대로 vi.mock 하고,
// 서버 로그인은 @/lib/http/client 의 api 를 가로챈다(응답은 실제 zod 스키마로 한 번 더 통과시킨다).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/client";
import Login from "@/pages/Login";

const state = vi.hoisted(() => ({
  site: "schoolmentor" as "schoolmentor" | "winning",
  signupEnabled: false,
  premiumSite: false,
}));
const mockGetSession = vi.fn();
const mockSetSession = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockPost = vi.fn();
const mockReplace = vi.fn();
const mockAssign = vi.fn();

vi.mock("@/config/site", () => ({
  site: {
    get features() {
      return { premiumSite: state.premiumSite };
    },
    get key() {
      return state.site;
    },
    get findPasswordLabel() {
      return state.site === "schoolmentor"
        ? "비밀번호를 잊으셨나요?"
        : "비밀번호 찾기";
    },
    get siteName() {
      if (state.premiumSite) return "위닝에듀 프리미엄";
      return state.site === "winning" ? "위닝에듀" : "스쿨멘토";
    },
    get brandName() {
      return state.site === "winning" ? "위닝에듀" : "스쿨멘토";
    },
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mockPost(...args)),
    }),
  },
}));

vi.mock("@/hooks/useSignupEnabled", () => ({
  useSignupEnabled: () => state.signupEnabled,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      setSession: (...args: unknown[]) => mockSetSession(...args),
      signInWithPassword: (...args: unknown[]) =>
        mockSignInWithPassword(...args),
    },
  },
}));

function renderLogin(entry = "/login") {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<p>첫 화면</p>} />
          <Route
            path="/teacher/first-password"
            element={<p>첫 비밀번호 설정 화면</p>}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function failure(status: number, code: string, detail: string) {
  return new ApiError({ status, code, detail });
}

beforeEach(() => {
  state.site = "schoolmentor";
  state.signupEnabled = false;
  state.premiumSite = false;
  vi.clearAllMocks();
  localStorage.clear();
  mockGetSession.mockResolvedValue({ data: { session: null } });
  mockSetSession.mockResolvedValue({ data: {}, error: null });
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      ...window.location,
      origin: "http://localhost",
      replace: mockReplace,
      assign: mockAssign,
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fillAndSubmit(identifier = "kim01", password = "pw1234") {
  fireEvent.change(
    screen.getByPlaceholderText("아이디 또는 이메일을 입력해 주세요."),
    {
      target: { value: identifier },
    },
  );
  fireEvent.change(screen.getByPlaceholderText("비밀번호를 입력해 주세요."), {
    target: { value: password },
  });
  fireEvent.click(screen.getByRole("button", { name: "로그인" }));
}

const OK_BODY = {
  session: { access_token: "at", refresh_token: "rt", expires_at: 99 },
  mustChangePassword: false,
  isTeacher: false,
};

describe("Login - 스쿨멘토 서버 로그인", () => {
  it("아이디 입력창(text)에 서버 로그인을 보내고 세션을 심은 뒤 이동한다", async () => {
    mockPost.mockResolvedValue(OK_BODY);
    renderLogin();

    const id = await screen.findByPlaceholderText(
      "아이디 또는 이메일을 입력해 주세요.",
    );
    expect(id).toHaveAttribute("type", "text");
    fireEvent.change(id, { target: { value: " Kim01 " } });
    fireEvent.change(screen.getByPlaceholderText("비밀번호를 입력해 주세요."), {
      target: { value: "pw1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(mockPost).toHaveBeenCalledWith("auth/login", {
      json: { identifier: " Kim01 ", password: "pw1234" },
    });
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: "at",
      refresh_token: "rt",
    });
    expect(mockSignInWithPassword).not.toHaveBeenCalled();
  });

  it("서버가 준 실패 문구를 그대로 보여 주고 세션을 심지 않는다", async () => {
    const message = "아이디 또는 비밀번호가 올바르지 않습니다. (실패 2/5회)";
    mockPost.mockRejectedValue(failure(401, "INVALID", message));
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(mockSetSession).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("가입 미완료 이메일(403 EMAIL_NOT_CONFIRMED) 문구도 서버가 준 그대로 보여 준다", async () => {
    const message =
      "가입이 끝나지 않은 이메일입니다. 회원가입을 다시 진행해 주세요.";
    mockPost.mockRejectedValue(failure(403, "EMAIL_NOT_CONFIRMED", message));
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit("stu@example.com");

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  it("서버가 답하지 못한 실패는 해요체 안내를 보여 준다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockPost.mockRejectedValue(new Error("down"));
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    expect(
      await screen.findByText(
        "로그인 처리 중 문제가 생겼어요. 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("응답이 12초를 넘기면 해요체 안내를 보여 준다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockPost.mockReturnValue(new Promise(() => {}));
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");
    vi.useFakeTimers();

    fillAndSubmit();
    await act(() => vi.advanceTimersByTimeAsync(12000));

    expect(
      screen.getByText(
        "로그인 응답이 지연되고 있어요. 새로고침 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("검증 실패(400)는 사유 문구(errors 첫 항목)를 보여 준다", async () => {
    const reason = "아이디와 비밀번호를 입력해 주세요.";
    mockPost.mockRejectedValue(
      new ApiError({
        status: 400,
        code: "VALIDATION_FAILED",
        detail: "요청 값이 올바르지 않아요.",
        problem: {
          type: "about:blank",
          title: "Bad Request",
          status: 400,
          detail: "요청 값이 올바르지 않아요.",
          code: "VALIDATION_FAILED",
          errors: [{ path: "identifier", message: reason }],
        },
      }),
    );
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(mockSetSession).not.toHaveBeenCalled();
  });

  it("mustChangePassword 면 첫 비밀번호 설정 화면으로 이동한다", async () => {
    mockPost.mockResolvedValue({
      ...OK_BODY,
      mustChangePassword: true,
      isTeacher: true,
    });
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    expect(
      await screen.findByText("첫 비밀번호 설정 화면"),
    ).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("교사는 redirect 가 없으면 교사 콘솔로 이동한다", async () => {
    mockPost.mockResolvedValue({ ...OK_BODY, isTeacher: true });
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/teacher"));
  });

  it("교사는 redirect 가 교사 콘솔 안이면 그대로 따른다", async () => {
    mockPost.mockResolvedValue({ ...OK_BODY, isTeacher: true });
    renderLogin("/login?redirect=/teacher/students");
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("/teacher/students"),
    );
  });

  it("교사는 redirect 가 교사 콘솔 밖이면 교사 콘솔로 이동한다", async () => {
    mockPost.mockResolvedValue({ ...OK_BODY, isTeacher: true });
    renderLogin("/login?redirect=/mypage");
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/teacher"));
  });

  it("교사가 아닌 계정은 redirect 를 그대로 따른다", async () => {
    mockPost.mockResolvedValue({ ...OK_BODY, isTeacher: false });
    renderLogin("/login?redirect=/mypage");
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/mypage"));
  });

  it("아이디 저장을 켜고 성공하면 아이디만 localStorage 에 남긴다", async () => {
    mockPost.mockResolvedValue(OK_BODY);
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fireEvent.click(screen.getByLabelText("아이디 저장"));
    fillAndSubmit("kim01", "pw1234");

    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    const stored = Object.keys(localStorage).map((k) => [
      k,
      localStorage.getItem(k),
    ]);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.[1]).toBe("kim01");
    expect(JSON.stringify(stored)).not.toContain("pw1234");
  });

  it("저장된 아이디는 다음 방문에 채워지고 체크가 켜져 있다", async () => {
    localStorage.setItem("schoolmentor.savedLoginId", "kim01");
    renderLogin();

    expect(
      await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요."),
    ).toHaveValue("kim01");
    expect(screen.getByLabelText("아이디 저장")).toBeChecked();
  });

  it("체크를 끄고 성공하면 저장된 아이디를 지운다", async () => {
    localStorage.setItem("schoolmentor.savedLoginId", "kim01");
    mockPost.mockResolvedValue(OK_BODY);
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fireEvent.click(screen.getByLabelText("아이디 저장"));
    fillAndSubmit("kim01", "pw1234");

    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(localStorage.length).toBe(0);
  });

  it("localStorage 가 막혀 있어도 로그인은 진행된다", async () => {
    mockPost.mockResolvedValue(OK_BODY);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fireEvent.click(screen.getByLabelText("아이디 저장"));
    fillAndSubmit();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    vi.restoreAllMocks();
  });
});

describe("Login - 브랜드 문구", () => {
  it("스쿨멘토는 제목과 가입 안내에 스쿨멘토를 쓰고 위닝에듀는 나오지 않는다", async () => {
    state.signupEnabled = true;
    renderLogin();
    expect(
      await screen.findByRole("heading", { name: /스쿨멘토에서 시작해요$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/아직 스쿨멘토 회원이 아니신가요\?/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/위닝에듀/)).toBeNull();
  });

  it("위닝은 기존 문구를 유지한다", async () => {
    state.site = "winning";
    state.signupEnabled = true;
    renderLogin();
    expect(
      await screen.findByRole("heading", { name: /위닝에듀에서 시작해요$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/아직 위닝에듀 회원이 아니신가요\?/),
    ).toBeInTheDocument();
  });
});

describe("Login - 위닝에듀 서버 로그인", () => {
  beforeEach(() => {
    state.site = "winning";
  });

  it("아이디 입력창을 보이고 /api/auth/login 으로 로그인한다", async () => {
    mockPost.mockResolvedValue({
      session: { access_token: "at", refresh_token: "rt", expires_at: 99 },
      mustChangePassword: false,
      isTeacher: false,
    });
    renderLogin();

    const id = await screen.findByPlaceholderText(
      "아이디 또는 이메일을 입력해 주세요.",
    );
    expect(id).toHaveAttribute("type", "text");
    expect(id).toHaveAttribute("name", "username");
    expect(screen.getByLabelText("아이디 저장")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /위닝에듀에서 시작해요$/ }),
    ).toBeInTheDocument();

    fireEvent.change(id, { target: { value: "kim@example.com" } });
    fireEvent.change(screen.getByPlaceholderText("비밀번호를 입력해 주세요."), {
      target: { value: "pw1234" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(mockPost.mock.calls[0]?.[0]).toBe("auth/login");
    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: "at",
      refresh_token: "rt",
    });
    expect(mockSignInWithPassword).not.toHaveBeenCalled();
  });
});

describe("Login - 비밀번호 찾기 링크 문구", () => {
  it("스쿨멘토는 '비밀번호를 잊으셨나요?' 로 보인다", async () => {
    renderLogin();

    expect(
      await screen.findByRole("link", { name: "비밀번호를 잊으셨나요?" }),
    ).toHaveAttribute("href", "/login/find-password");
    expect(screen.queryByRole("link", { name: "비밀번호 찾기" })).toBeNull();
  });

  it("위닝은 '비밀번호 찾기' 를 유지한다", async () => {
    state.site = "winning";
    renderLogin();

    expect(
      await screen.findByRole("link", { name: "비밀번호 찾기" }),
    ).toHaveAttribute("href", "/login/find-password");
  });
});

describe("Login - 카카오 로그인", () => {
  it("로그인 버튼과 아이디 찾기 줄 사이에 구분선과 카카오 로그인 버튼이 있다", async () => {
    renderLogin();

    const submit = await screen.findByRole("button", { name: "로그인" });
    const divider = screen.getByText("간편 로그인");
    const kakao = screen.getByRole("button", { name: "카카오 로그인" });
    const findId = screen.getByRole("link", { name: "아이디 찾기" });
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(follows(submit, divider)).toBe(true);
    expect(follows(divider, kakao)).toBe(true);
    expect(follows(kakao, findId)).toBe(true);
  });

  it("카카오 로그인을 누르면 login 으로 시작하고 돌아올 곳과 redirect 를 기억한다", async () => {
    mockPost.mockResolvedValue({ authorizeUrl: "https://kauth.example/go" });
    renderLogin("/login?redirect=/mypage");

    fireEvent.click(
      await screen.findByRole("button", { name: "카카오 로그인" }),
    );

    await waitFor(() =>
      expect(mockAssign).toHaveBeenCalledWith("https://kauth.example/go"),
    );
    expect(mockPost).toHaveBeenCalledWith("auth/kakao/start", {
      json: { intent: "login" },
    });
    expect(JSON.parse(sessionStorage.getItem("kakao-return") ?? "{}")).toEqual({
      origin: "/login?redirect=/mypage",
      redirect: "/mypage",
    });
  });
});

describe("Login - 카카오 안내 줄(결정 17)", () => {
  const HINT = "카카오로 가입하셨다면 아래 카카오로 로그인을 이용해 주세요.";

  it("INVALID 실패는 서버 문구 아래 줄에 카카오 안내를 붙인다", async () => {
    const message = "아이디 또는 비밀번호가 올바르지 않습니다.";
    mockPost.mockRejectedValue(failure(401, "INVALID", message));
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    const first = await screen.findByText(message);
    const hint = screen.getByText(HINT);
    expect(first).not.toBe(hint);
    expect(
      Boolean(
        first.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it("잠김 실패에는 카카오 안내를 붙이지 않는다", async () => {
    const message = "로그인 시도가 너무 많아 잠겼습니다.";
    mockPost.mockRejectedValue(failure(429, "LOCKED", message));
    renderLogin();
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요.");

    fillAndSubmit();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(HINT)).toBeNull();
  });
});

describe("프리미엄 로그인 랜딩(COM-001, COM-008, COM-016)", () => {
  beforeEach(() => {
    state.site = "winning";
    state.premiumSite = true;
  });

  it("사진 배경 위에 아이디 폼, 카카오 로그인, 찾기 링크, 회원 전용 안내를 둔다", async () => {
    renderLogin();

    expect(
      await screen.findByRole("button", { name: "로그인" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("login-background")).toHaveAttribute(
      "src",
      expect.stringContaining("login-background"),
    );
    expect(screen.getByRole("button", { name: /카카오/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "아이디 찾기" })).toHaveAttribute(
      "href",
      "/login/find-id",
    );
    expect(screen.getByRole("link", { name: "비밀번호 찾기" })).toHaveAttribute(
      "href",
      "/login/find-password",
    );
    expect(screen.getByText(/프리미엄 회원 전용 서비스/)).toHaveTextContent(
      "함께 제공되는 위닝에듀 프리미엄 서비스예요",
    );
  });

  it("원래 가려던 메뉴로 돌려보낸다(COM-003)", async () => {
    mockPost.mockResolvedValue(OK_BODY);
    renderLogin("/login?redirect=%2Finfo%2Fcolumn");

    await screen.findByRole("button", { name: "로그인" });
    fillAndSubmit();

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("/info/column"),
    );
  });

  it.each([
    ["/login", "/"],
    ["/login?redirect=%2Fteacher", "/"],
    ["/login?redirect=%2Fteacher%2Fstudents", "/teacher/students"],
    ["/login?redirect=%2Finfo%2Fcolumn", "/info/column"],
  ])("선생님이 %s 에서 로그인하면 %s 로 간다", async (entry, to) => {
    mockPost.mockResolvedValue({ ...OK_BODY, isTeacher: true });
    renderLogin(entry);

    await screen.findByRole("button", { name: "로그인" });
    fillAndSubmit();

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(to));
  });

  it("이미 로그인한 사람은 컨설턴트 단추의 주소로 와도 첫 화면으로 간다", async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: "u1" } } },
    });
    renderLogin("/login?redirect=%2Fteacher");

    expect(await screen.findByText("첫 화면")).toBeInTheDocument();
  });

  it("카카오 로그인에도 컨설턴트 단추의 주소를 넘기지 않는다", async () => {
    mockPost.mockResolvedValue({ authorizeUrl: "https://kauth.example/go" });
    renderLogin("/login?redirect=%2Fteacher");

    fireEvent.click(await screen.findByRole("button", { name: /카카오/ }));

    await waitFor(() => expect(mockAssign).toHaveBeenCalled());
    expect(
      JSON.parse(sessionStorage.getItem("kakao-return") ?? "{}").redirect,
    ).toBeNull();
  });

  it("사이트 이름으로 인사한다", async () => {
    renderLogin();

    expect(
      await screen.findByText("위닝에듀 프리미엄에서 시작해요"),
    ).toBeInTheDocument();
  });

  it("프리미엄이 아니면 사진 배경이 없다", async () => {
    state.premiumSite = false;
    renderLogin();

    await screen.findByRole("button", { name: "로그인" });
    expect(screen.queryByTestId("login-background")).toBeNull();
  });
});

describe("Login - 아이디를 잃은 안내", () => {
  const HELP = "아이디나 비밀번호를 잃으셨으면 위닝에듀에 문의해 주세요";

  it("프리미엄 사이트는 로그인 폼 아래에 문의 안내를 보인다", async () => {
    state.site = "winning";
    state.premiumSite = true;
    renderLogin();

    expect(await screen.findByText(HELP)).toBeInTheDocument();
  });

  it("본 사이트는 문의 안내가 없다", async () => {
    state.site = "winning";
    renderLogin();

    await screen.findByRole("button", { name: "로그인" });
    expect(screen.queryByText(HELP)).not.toBeInTheDocument();
  });
});
