// 카카오 로그인 버튼: 돌아올 곳을 기억하고 카카오로 보낸다. 돌아와서는 취소, 실패, 이메일 미인증을 알린다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/client";

const mocks = vi.hoisted(() => ({ post: vi.fn(), assign: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.post(...args)),
    }),
  },
}));

import KakaoLoginButton from "@/components/kakao/KakaoLoginButton";

function renderButton(
  entry: string | { pathname: string; search?: string; state: unknown },
  onEmailSignup = vi.fn(),
) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <KakaoLoginButton
          intent="login"
          redirect="/mypage"
          onEmailSignup={onEmailSignup}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onEmailSignup;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, assign: mocks.assign },
  });
});

describe("KakaoLoginButton", () => {
  it("디자인 가이드 글자와 공식 심볼을 쓴다", () => {
    renderButton("/login");
    const button = screen.getByRole("button", { name: "카카오 로그인" });
    expect(button.querySelector("svg path")?.getAttribute("fill")).toBe(
      "#191919",
    );
  });

  it("돌아올 곳을 기억하고 카카오 동의 화면으로 보낸다", async () => {
    mocks.post.mockResolvedValue({ authorizeUrl: "https://kauth.example/x" });
    renderButton("/login?redirect=/mypage");

    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));

    expect(await screen.findByText("카카오로 이동 중...")).toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.assign).toHaveBeenCalledWith("https://kauth.example/x"),
    );
    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/start", {
      json: { intent: "login" },
    });
    expect(
      JSON.parse(window.sessionStorage.getItem("kakao-return") ?? ""),
    ).toEqual({ origin: "/login?redirect=/mypage", redirect: "/mypage" });
  });

  it("누른 뒤 응답이 오기 전에 버튼이 사라져도 응답이 오면 카카오 동의 화면으로 보낸다", async () => {
    let respond: (body: { authorizeUrl: string }) => void = () => {};
    mocks.post.mockReturnValue(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    renderButton("/login");
    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));
    cleanup();

    await act(async () => {
      respond({ authorizeUrl: "https://kauth.example/x" });
    });

    expect(mocks.assign).toHaveBeenCalledWith("https://kauth.example/x");
  });

  it("카카오에서 뒤로 와 bfcache 로 복원되면 버튼을 다시 누를 수 있다", async () => {
    mocks.post.mockResolvedValue({ authorizeUrl: "https://kauth.example/x" });
    renderButton("/login");
    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));
    await screen.findByText("카카오로 이동 중...");

    act(() => {
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    });

    expect(
      await screen.findByRole("button", { name: "카카오 로그인" }),
    ).toBeEnabled();
  });

  it("시작에 실패하면 실패 문구를 보이고 다시 누를 수 있다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 500, code: "X", detail: "x" }),
    );
    renderButton("/login");

    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));

    expect(
      await screen.findByText(
        "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "카카오 로그인" })).toBeEnabled();
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("네트워크가 끊겨 실패하면 연결 상태 확인 문구를 보인다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: null, code: "NETWORK", detail: "x" }),
    );
    renderButton("/login");

    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));

    expect(
      await screen.findByText("연결 상태를 확인한 뒤 다시 시도해 주세요."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/문제가 생겼어요/)).not.toBeInTheDocument();
  });

  it("취소하고 돌아오면 취소 문구를 보인다", () => {
    renderButton({ pathname: "/login", state: { kakaoNotice: "cancelled" } });
    expect(screen.getByText("카카오 로그인을 취소했어요.")).toBeInTheDocument();
  });

  it("이메일 미인증으로 돌아오면 안내 창을 열고 이메일 가입으로 보낼 수 있다", async () => {
    const onEmailSignup = renderButton({
      pathname: "/signup/method",
      state: { kakaoNotice: "email_unverified" },
    });

    expect(
      await screen.findByText("카카오 계정 이메일을 확인해 주세요"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "이메일로 가입하기" }));
    expect(onEmailSignup).toHaveBeenCalled();
  });

  it("이메일 미인증 안내 창은 닫을 수 있다", async () => {
    renderButton({
      pathname: "/login",
      state: { kakaoNotice: "email_unverified" },
    });

    fireEvent.click(await screen.findByRole("button", { name: "닫기" }));

    await waitFor(() =>
      expect(
        screen.queryByText("카카오 계정 이메일을 확인해 주세요"),
      ).not.toBeInTheDocument(),
    );
  });
});
