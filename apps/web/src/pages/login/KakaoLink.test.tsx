// 카카오 연결 화면(/login/kakao/link): 같은 이메일 회원이 비밀번호 한 번으로 로그인하고 카카오를 연결한다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";

const mocks = vi.hoisted(() => ({
  site: "winning" as "winning" | "schoolmentor",
  post: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
  setSession: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: {
    get key() {
      return mocks.site;
    },
    get findPasswordLabel() {
      return mocks.site === "schoolmentor"
        ? "비밀번호를 잊으셨나요?"
        : "비밀번호 찾기";
    },
    get brandName() {
      return mocks.site === "winning" ? "위닝에듀" : "스쿨멘토";
    },
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
    delete: (...args: unknown[]) => mocks.del(...args),
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { setSession: mocks.setSession } },
}));

import KakaoLink from "@/pages/login/KakaoLink";

const pendingLink = {
  mode: "link",
  email: "abcdef@gmail.com",
  name: null,
  phone: null,
  birthDate: null,
  gender: null,
};

const loggedIn = {
  session: { access_token: "a", refresh_token: "r", expires_at: 1 },
  linked: true,
};

function Probe() {
  const location = useLocation();
  const state = location.state as { kakaoNotice?: string } | null;
  return (
    <>
      <p data-testid="path">{location.pathname + location.search}</p>
      <p data-testid="notice">{state?.kakaoNotice ?? ""}</p>
    </>
  );
}

function renderLink() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <ToastProvider>
        <MemoryRouter initialEntries={["/login/kakao/link"]}>
          <Routes>
            <Route path="/login/kakao/link" element={<KakaoLink />} />
            <Route path="*" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.site = "winning";
  mocks.setSession.mockResolvedValue({ error: null });
  mocks.get.mockResolvedValue(pendingLink);
  mocks.del.mockResolvedValue(undefined);
});

describe("KakaoLink 본문", () => {
  it("카카오 이메일을 서버와 같은 모양으로 가려서 본문에 보인다", async () => {
    renderLink();

    expect(
      await screen.findByText(
        "카카오 계정 이메일 ab****@gm***.com로 가입한 위닝에듀 계정이 있어요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/abcdef@gmail\.com/)).toBeNull();
  });
});

describe("KakaoLink 이메일 가리기", () => {
  it.each([
    ["ab@x.io", "a*@x*.io"],
    ["abc@abc.co.kr", "ab****@ab***.kr"],
    ["noatsign", "****"],
    ["@gmail.com", "****"],
  ])("%s 는 %s 로 보인다", async (email, masked) => {
    mocks.get.mockResolvedValue({ ...pendingLink, email });
    renderLink();

    expect(
      await screen.findByText(
        `카카오 계정 이메일 ${masked}로 가입한 위닝에듀 계정이 있어요.`,
      ),
    ).toBeInTheDocument();
  });
});

describe("KakaoLink 진입", () => {
  async function expectErrorNotice() {
    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/login"),
    );
    expect(screen.getByTestId("notice")).toHaveTextContent("error");
  }

  it("임시 보관을 읽지 못하면 로그인으로 돌려보내 실패를 알린다", async () => {
    mocks.get.mockRejectedValue(
      new ApiError({ status: 401, code: "KAKAO_PENDING_MISSING", detail: "x" }),
    );
    renderLink();

    await expectErrorNotice();
  });

  it("임시 보관이 가입용이면 로그인으로 돌려보내 실패를 알린다", async () => {
    mocks.get.mockResolvedValue({ ...pendingLink, mode: "signup" });
    renderLink();

    await expectErrorNotice();
  });
});

async function submitPassword(password = "pw1234") {
  fireEvent.change(await screen.findByLabelText("비밀번호"), {
    target: { value: password },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "로그인하고 카카오 연결" }),
  );
}

describe("KakaoLink 비밀번호 제출", () => {
  it("연결되면 홈으로 가고 연결 완료를 토스트로 알린다", async () => {
    mocks.post.mockResolvedValue(loggedIn);
    renderLink();

    await submitPassword();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/"),
    );
    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/link-login", {
      json: { password: "pw1234" },
    });
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "a",
      refresh_token: "r",
    });
    expect(
      await screen.findByText(
        "카카오 연결이 완료됐어요. 다음부터 카카오로 로그인할 수 있어요.",
      ),
    ).toBeInTheDocument();
  });

  it("다른 카카오가 이미 연결된 계정이면 로그인만 하고 그 사실을 알린다", async () => {
    mocks.post.mockResolvedValue({ ...loggedIn, linked: false });
    renderLink();

    await submitPassword();

    expect(
      await screen.findByText(
        "이 계정에는 다른 카카오 계정이 연결되어 있어요. 마이페이지에서 연결을 해제한 뒤 다시 연결해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("path")).toHaveTextContent("/");
  });

  it("비밀번호가 비어 있으면 제출할 수 없다", async () => {
    renderLink();

    await screen.findByLabelText("비밀번호");

    expect(
      screen.getByRole("button", { name: "로그인하고 카카오 연결" }),
    ).toBeDisabled();
  });
});

describe("KakaoLink 제출 실패", () => {
  it.each([
    [401, "INVALID", "아이디 또는 비밀번호가 올바르지 않습니다."],
    [
      403,
      "KAKAO_TEACHER_NOT_ALLOWED",
      "선생님 계정은 카카오로 로그인할 수 없어요.",
    ],
  ])(
    "%s %s 는 서버 문구를 비밀번호 칸 아래에 보인다",
    async (status, code, detail) => {
      mocks.post.mockRejectedValue(new ApiError({ status, code, detail }));
      renderLink();

      await submitPassword();

      expect(await screen.findByText(detail)).toBeInTheDocument();
      expect(screen.queryByTestId("path")).toBeNull();
    },
  );

  it.each(["FIRST_LOGIN_REQUIRED", "TEMP_PASSWORD_EXPIRED"])(
    "403 %s 는 받은 아이디로 먼저 로그인하라고 안내한다",
    async (code) => {
      mocks.post.mockRejectedValue(
        new ApiError({ status: 403, code, detail: "서버 문구" }),
      );
      renderLink();

      await submitPassword();

      expect(
        await screen.findByText(
          "받으신 아이디와 비밀번호로 먼저 로그인해 주세요.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText("서버 문구")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("새 비밀번호")).not.toBeInTheDocument();
    },
  );

  it("검증 실패는 errors 첫 문구를 보인다", async () => {
    const reason = "비밀번호를 입력해 주세요.";
    mocks.post.mockRejectedValue(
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
          errors: [{ path: "password", message: reason }],
        },
      }),
    );
    renderLink();

    await submitPassword();

    expect(await screen.findByText(reason)).toBeInTheDocument();
  });

  it.each([
    [401, "KAKAO_PENDING_MISSING"],
    [409, "KAKAO_PENDING_MODE_MISMATCH"],
  ])("%s %s 는 로그인으로 돌려보내 실패를 알린다", async (status, code) => {
    mocks.post.mockRejectedValue(new ApiError({ status, code, detail: "x" }));
    renderLink();

    await submitPassword();

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/login"),
    );
    expect(screen.getByTestId("notice")).toHaveTextContent("error");
  });

  it("서버 응답이 아닌 실패는 일반 문구를 보인다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.post.mockRejectedValue(new Error("network"));
    renderLink();

    await submitPassword();

    expect(
      await screen.findByText(
        "로그인 처리 중 문제가 발생했습니다. 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
  });
});

describe("KakaoLink 다른 방법", () => {
  it("다른 방법으로 로그인을 누르면 임시 보관을 버리고 로그인으로 간다", async () => {
    renderLink();

    fireEvent.click(
      await screen.findByRole("button", { name: "다른 방법으로 로그인" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("path")).toHaveTextContent("/login"),
    );
    expect(mocks.del).toHaveBeenCalledWith("auth/kakao/pending");
    expect(screen.getByTestId("notice")).toHaveTextContent("");
  });

  it.each([
    ["winning", "비밀번호 찾기"],
    ["schoolmentor", "비밀번호를 잊으셨나요?"],
  ] as const)(
    "%s 는 비밀번호 찾기 링크를 '%s' 로 보인다",
    async (site, label) => {
      mocks.site = site;
      renderLink();

      expect(await screen.findByRole("link", { name: label })).toHaveAttribute(
        "href",
        "/login/find-password",
      );
    },
  );
});
