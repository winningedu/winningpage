// 발급 계정의 처음 로그인: 임시 비밀번호로 로그인하면 같은 자리에서 새 비밀번호를 정하고 바로 들어간다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/client";
import Login from "@/pages/Login";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  setSession: vi.fn(),
  replace: vi.fn(),
  pwned: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: {
    features: { premiumSite: false },
    key: "winning",
    findPasswordLabel: "비밀번호 찾기",
    siteName: "위닝에듀",
    brandName: "위닝에듀",
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

vi.mock("@/lib/pwnedPassword", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwnedPassword")>()),
  checkPwnedPassword: mocks.pwned,
}));

vi.mock("@/hooks/useSignupEnabled", () => ({ useSignupEnabled: () => false }));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      setSession: mocks.setSession,
    },
  },
}));

const ID = "wp27abcd";
const TEMP = "temp2345ab";
const NEXT = "newpass123";

const SESSION = {
  session: { access_token: "at", refresh_token: "rt", expires_at: 99 },
  mustChangePassword: false,
  isTeacher: false,
};

const REQUIRED = new ApiError({
  status: 403,
  code: "FIRST_LOGIN_REQUIRED",
  detail: "새 비밀번호를 정해 주세요.",
});

let currentUrl = "";
let historyState: unknown = null;

function LocationProbe() {
  const location = useLocation();
  currentUrl = location.pathname + location.search;
  historyState = location.state;
  return null;
}

function renderLogin(entry = "/login") {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[entry]}>
        <LocationProbe />
        <Routes>
          <Route path="/login" element={<Login />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** 임시 비밀번호로 로그인해 새 비밀번호 칸이 나온 상태까지 간다. */
async function reachNewPassword(entry?: string) {
  mocks.post.mockRejectedValueOnce(REQUIRED);
  renderLogin(entry);
  fireEvent.change(
    await screen.findByPlaceholderText("아이디 또는 이메일을 입력해 주세요."),
    { target: { value: ID } },
  );
  fireEvent.change(screen.getByPlaceholderText("비밀번호를 입력해 주세요."), {
    target: { value: TEMP },
  });
  fireEvent.click(screen.getByRole("button", { name: "로그인" }));
  await screen.findByLabelText("새 비밀번호");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.post.mockReset();
  mocks.pwned.mockResolvedValue("ok");
  mocks.setSession.mockResolvedValue({ error: null });
  localStorage.clear();
  sessionStorage.clear();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, replace: mocks.replace },
  });
});

describe("Login 처음 로그인", () => {
  it("아이디와 비밀번호 칸 대신 새 비밀번호 두 칸과 버튼 하나를 보이고 첫 칸에 초점을 둔다", async () => {
    await reachNewPassword();

    const next = screen.getByLabelText("새 비밀번호");
    const confirm = screen.getByLabelText("새 비밀번호 확인");
    for (const input of [next, confirm]) {
      expect(input).toHaveAttribute("type", "password");
      expect(input).toHaveAttribute("autocomplete", "new-password");
    }
    expect(next).toHaveFocus();
    // 초점을 받는 칸이 왜 이 칸이 나왔는지도 읽어 준다.
    expect(next).toHaveAccessibleDescription(
      "새 비밀번호를 정해 주세요. 8자 이상, 영문과 숫자를 함께 써 주세요",
    );
    expect(
      screen.getByRole("button", { name: "새 비밀번호로 시작하기" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("아이디 또는 이메일을 입력해 주세요."),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "로그인" }),
    ).not.toBeInTheDocument();
  });
});

function submitNewPassword(password = NEXT, confirm = password) {
  fireEvent.change(screen.getByLabelText("새 비밀번호"), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), {
    target: { value: confirm },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "새 비밀번호로 시작하기" }),
  );
}

describe("Login 처음 로그인 - 새 비밀번호 저장", () => {
  it("새 비밀번호를 정하는 동안에는 카카오 로그인과 찾기 링크를 숨기고, 돌아가면 다시 보인다", async () => {
    await reachNewPassword();

    expect(screen.queryByRole("button", { name: /카카오/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "아이디 찾기" })).toBeNull();
    expect(screen.queryByRole("link", { name: "비밀번호 찾기" })).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "아이디 다시 입력하기" }),
    );
    expect(screen.getByRole("button", { name: /카카오/ })).toBeVisible();
    expect(screen.getByRole("link", { name: "아이디 찾기" })).toBeVisible();
  });

  it("first-login 으로 보내고 받은 세션을 심은 뒤 원래 가려던 곳으로 간다", async () => {
    await reachNewPassword("/login?redirect=/mypage");
    mocks.post.mockResolvedValue(SESSION);

    submitNewPassword();

    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/mypage"));
    expect(mocks.pwned).toHaveBeenCalledWith(NEXT);
    expect(mocks.post).toHaveBeenLastCalledWith("auth/first-login", {
      json: { identifier: ID, tempPassword: TEMP, password: NEXT },
    });
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "at",
      refresh_token: "rt",
    });
  });

  it("임시 비밀번호는 주소, 기록 상태, 저장소, 콘솔에 남기지 않는다", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map(
      (level) => vi.spyOn(console, level).mockImplementation(() => {}),
    );
    await reachNewPassword();
    mocks.post.mockResolvedValue(SESSION);

    submitNewPassword();

    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    const left = JSON.stringify([
      currentUrl,
      historyState,
      window.history.state,
      { ...localStorage },
      { ...sessionStorage },
      logs.map((spy) => spy.mock.calls),
    ]);
    expect(left).not.toContain(TEMP);
    expect(left).not.toContain(NEXT);
    for (const spy of logs) spy.mockRestore();
  });
});

describe("Login 처음 로그인 - 보내기 전 검사", () => {
  it.each([
    ["8자 미만", "abc123"],
    ["숫자 없음", "abcdefgh"],
    ["영문 없음", "12345678"],
  ])("규칙에 어긋나면(%s) 오류를 알리고 보내지 않는다", async (_n, value) => {
    await reachNewPassword();

    submitNewPassword(value);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "8자 이상, 영문과 숫자를 함께 써 주세요",
    );
    const next = screen.getByLabelText("새 비밀번호");
    expect(next).toBeInvalid();
    expect(next).toHaveAccessibleDescription(
      "새 비밀번호를 정해 주세요. 8자 이상, 영문과 숫자를 함께 써 주세요",
    );
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("두 칸이 다르면 확인 칸에 알리고 보내지 않는다", async () => {
    await reachNewPassword();

    submitNewPassword(NEXT, `${NEXT}x`);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "새 비밀번호가 서로 다릅니다.",
    );
    expect(
      screen.getByLabelText("새 비밀번호 확인"),
    ).toHaveAccessibleDescription("새 비밀번호가 서로 다릅니다.");
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("유출된 비밀번호면 알리고 보내지 않는다", async () => {
    await reachNewPassword();
    mocks.pwned.mockResolvedValue("pwned");

    submitNewPassword();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "유출된 적 있는 비밀번호예요. 다른 비밀번호를 입력해 주세요.",
    );
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });
});

function refused(status: number, code: string, detail: string) {
  return new ApiError({ status, code, detail });
}

describe("Login 처음 로그인 - 서버 거절", () => {
  it.each([
    [401, "INVALID", "아이디 또는 비밀번호가 올바르지 않습니다. (실패 1/5회)"],
    [403, "TEMP_PASSWORD_EXPIRED", "위닝에듀에 다시 요청해 주세요."],
    [409, "FIRST_LOGIN_RETRY", "다시 로그인해 주세요."],
    [409, "PASSWORD_SET_SIGN_IN", "새 비밀번호로 로그인해 주세요."],
    [409, "REISSUE_NEEDED", "위닝에듀에 임시 비밀번호를 다시 요청해 주세요."],
  ])(
    "%s %s 는 문구를 알리고 아이디 칸으로 돌아간다",
    async (status, code, detail) => {
      await reachNewPassword();
      mocks.post.mockRejectedValue(refused(status, code, detail));

      submitNewPassword();

      expect(await screen.findByRole("alert")).toHaveTextContent(detail);
      expect(
        screen.getByPlaceholderText("아이디 또는 이메일을 입력해 주세요."),
      ).toHaveValue(ID);
      const password = screen.getByPlaceholderText("비밀번호를 입력해 주세요.");
      expect(password).toHaveValue("");
      expect(password).toHaveFocus();
      expect(password).toHaveAccessibleDescription(detail);
      expect(screen.queryByLabelText("새 비밀번호")).not.toBeInTheDocument();
    },
  );

  it.each([
    [400, "PASSWORD_PWNED", "유출된 적 있는 비밀번호예요."],
    [
      400,
      "PASSWORD_SAME_AS_TEMP",
      "임시 비밀번호와 다른 비밀번호를 입력해 주세요.",
    ],
    [400, "PASSWORD_TOO_LONG", "비밀번호가 너무 깁니다."],
    [429, "LOCKED", "10분 동안 로그인할 수 없습니다."],
    [503, "RETRY", "잠시 후 다시 시도해 주세요."],
  ])("%s %s 는 새 비밀번호 칸에서 알린다", async (status, code, detail) => {
    await reachNewPassword();
    mocks.post.mockRejectedValue(refused(status, code, detail));

    submitNewPassword();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(detail);
    expect(screen.getByLabelText("새 비밀번호")).toHaveAccessibleDescription(
      `새 비밀번호를 정해 주세요. ${alert.textContent}`,
    );
  });

  it.each([
    ["응답 없음", new ApiError({ status: null, code: "TIMEOUT", detail: "x" })],
    ["알 수 없는 실패", new Error("boom")],
  ])(
    "%s이면 저장 여부를 모른다고 알리고 아이디 칸으로 돌아간다",
    async (_name, error) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      await reachNewPassword();
      mocks.post.mockRejectedValue(error);

      submitNewPassword();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "처리 결과를 확인하지 못했어요. 새 비밀번호로 로그인해 보고, 안 되면 받으신 비밀번호로 다시 로그인해 주세요.",
      );
    },
  );

  it("세션을 심지 못하면 새 비밀번호로 로그인하라고 알린다", async () => {
    await reachNewPassword();
    mocks.post.mockResolvedValue(SESSION);
    mocks.setSession.mockResolvedValue({ error: new Error("x") });

    submitNewPassword();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "비밀번호를 정했어요. 새 비밀번호로 로그인해 주세요.",
    );
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("보내는 동안 버튼은 잠그고 칸은 읽기 전용으로 두어 초점을 잃지 않고 두 번 보내지 않는다", async () => {
    await reachNewPassword();
    mocks.post.mockReturnValue(new Promise(() => {}));

    const confirm = screen.getByLabelText("새 비밀번호 확인");
    confirm.focus();
    submitNewPassword();

    const button = screen.getByRole("button", { name: "비밀번호 저장 중..." });
    expect(button).toBeDisabled();
    for (const input of [screen.getByLabelText("새 비밀번호"), confirm]) {
      expect(input).toHaveAttribute("readonly");
      expect(input).toBeEnabled();
    }
    expect(confirm).toHaveFocus();
    fireEvent.submit(button);
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.post).toHaveBeenCalledTimes(2);
  });
});

describe("Login 처음 로그인 - 초점과 오류 지우기", () => {
  it.each([
    ["규칙 위반", "abc", "abc", "새 비밀번호"],
    ["불일치", NEXT, `${NEXT}x`, "새 비밀번호 확인"],
  ])(
    "검사에 걸리면(%s) 첫 잘못된 칸으로 초점을 옮긴다",
    async (_name, password, confirm, label) => {
      await reachNewPassword();

      submitNewPassword(password, confirm);

      await waitFor(() => expect(screen.getByLabelText(label)).toHaveFocus());
    },
  );

  it.each([
    ["유출 확인", () => mocks.pwned.mockResolvedValue("pwned")],
    [
      "서버 거절",
      () =>
        mocks.post.mockRejectedValue(
          refused(503, "RETRY", "잠시 후 다시 시도해 주세요."),
        ),
    ],
  ])("%s에 걸리면 새 비밀번호 칸으로 초점을 옮긴다", async (_name, arrange) => {
    await reachNewPassword();
    arrange();
    screen.getByLabelText("새 비밀번호 확인").focus();

    submitNewPassword();

    await screen.findByRole("alert");
    await waitFor(() =>
      expect(screen.getByLabelText("새 비밀번호")).toHaveFocus(),
    );
  });
});

describe("Login 처음 로그인 - 고치면 오류가 사라진다", () => {
  function type(label: string, value: string) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }

  it("새 비밀번호를 고치면 그 칸의 규칙 오류를 지운다", async () => {
    await reachNewPassword();
    submitNewPassword("abc");
    await screen.findByRole("alert");

    type("새 비밀번호", "abcd");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("새 비밀번호")).toBeValid();
  });

  it("새 비밀번호를 고치면 서버가 알린 오류도 지운다", async () => {
    await reachNewPassword();
    mocks.post.mockRejectedValue(
      refused(503, "RETRY", "잠시 후 다시 시도해 주세요."),
    );
    submitNewPassword();
    await screen.findByRole("alert");

    type("새 비밀번호", `${NEXT}a`);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("확인 칸을 고치면 불일치 오류를 지운다", async () => {
    await reachNewPassword();
    submitNewPassword(NEXT, `${NEXT}x`);
    await screen.findByRole("alert");

    type("새 비밀번호 확인", NEXT);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Login 처음 로그인 - 아이디 다시 입력하기", () => {
  const BACK = "아이디 다시 입력하기";
  const RATE_LIMITED = "요청이 너무 많아요. 10분 뒤에 다시 시도해 주세요.";

  it.each([
    [429, "LOCKED", "10분 동안 로그인할 수 없습니다."],
    [429, "RATE_LIMITED", RATE_LIMITED],
  ])(
    "%s %s 문구를 본 회원이 문구 없이 아이디 칸으로 돌아간다",
    async (status, code, detail) => {
      await reachNewPassword();
      mocks.post.mockRejectedValue(refused(status, code, detail));
      submitNewPassword();
      expect(await screen.findByRole("alert")).toHaveTextContent(detail);

      fireEvent.click(screen.getByRole("button", { name: BACK }));

      const id = screen.getByPlaceholderText(
        "아이디 또는 이메일을 입력해 주세요.",
      );
      expect(id).toHaveValue(ID);
      expect(id).toHaveFocus();
      expect(
        screen.getByPlaceholderText("비밀번호를 입력해 주세요."),
      ).toHaveValue("");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.queryByText(detail)).not.toBeInTheDocument();
    },
  );

  it("보내는 동안에는 돌아갈 수 없다", async () => {
    await reachNewPassword();
    mocks.post.mockReturnValue(new Promise(() => {}));

    submitNewPassword();

    expect(screen.getByRole("button", { name: BACK })).toBeDisabled();
  });
});

describe("Login 처음 로그인 - 알림 영역", () => {
  it("규칙 안내와 오류는 role 이 정해진 서로 다른 요소다", async () => {
    await reachNewPassword();
    const hint = screen.getByText("8자 이상, 영문과 숫자를 함께 써 주세요");
    expect(hint).toHaveAttribute("role", "status");

    submitNewPassword("abc");

    const alert = await screen.findByRole("alert");
    expect(alert).not.toBe(hint);
    expect(hint).toHaveAttribute("role", "status");
    expect(hint).not.toBeInTheDocument();
  });
});
