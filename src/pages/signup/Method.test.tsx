// 가입 방법 선택(copy.md 1절): 유형을 고른 뒤 카카오로 가입할지 이메일로 가입할지 고른다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider } from "@/context/SignupContext";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  delete: vi.fn(),
  schoolSignup: false,
}));

vi.mock("@/config/site", () => ({
  site: {
    brandName: "위닝에듀",
    get features() {
      return { schoolSignup: mocks.schoolSignup };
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
    delete: (...args: unknown[]) => mocks.delete(...args),
  },
}));

import Method from "./Method";

function Probe() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

function renderMethod(flow: object | null) {
  if (flow) {
    window.sessionStorage.setItem("signup-flow", JSON.stringify(flow));
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/signup/method"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/method" element={<Method />} />
            <Route path="*" element={<Probe />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function storedFlow() {
  return JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.schoolSignup = false;
  mocks.delete.mockResolvedValue(undefined);
  window.sessionStorage.clear();
});

describe("Method 가입 방법 선택", () => {
  it("유형에 맞는 제목과 카카오 버튼, 안내, 이메일 가입, 로그인 링크를 보인다", () => {
    renderMethod({ memberType: "parent" });

    expect(screen.getByText("학부모 회원으로")).toBeInTheDocument();
    expect(screen.getByText("가입 방법을 선택해 주세요")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "카카오 로그인" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("이메일 인증과 비밀번호 입력 없이 가입할 수 있어요."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "이메일로 가입하기" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("카카오 버튼은 가입으로 카카오를 시작한다", async () => {
    mocks.post.mockResolvedValue({ authorizeUrl: "https://kauth.example/x" });
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign: vi.fn() },
    });
    renderMethod({ memberType: "student" });

    fireEvent.click(screen.getByRole("button", { name: "카카오 로그인" }));

    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith("auth/kakao/start", {
        json: { intent: "signup" },
      }),
    );
  });

  it("유형이 없으면 유형 선택으로 돌려보낸다", () => {
    renderMethod(null);
    expect(screen.getByTestId("path")).toHaveTextContent(/^\/signup$/);
  });

  it.each([
    ["student", false, "/signup/student/birth"],
    ["student", true, "/signup/student"],
    ["parent", false, "/signup/parent"],
  ])(
    "이메일로 가입하기(%s, 학교 가입 %s)는 기존 이메일 흐름 %s 로 간다",
    async (memberType, schoolSignup, path) => {
      mocks.schoolSignup = schoolSignup as boolean;
      renderMethod({ memberType });

      fireEvent.click(
        screen.getByRole("button", { name: "이메일로 가입하기" }),
      );

      expect(screen.getByTestId("path")).toHaveTextContent(path as string);
      await waitFor(() =>
        expect(mocks.delete).toHaveBeenCalledWith("auth/kakao/pending"),
      );
    },
  );

  it("카카오 모드였다면 이메일로 가입하기가 카카오 모드를 끝낸다", async () => {
    renderMethod({
      memberType: "parent",
      kakao: {
        email: "kakao@example.com",
        phone: "01012345678",
        name: "김카카오",
        birthDate: "19800101",
        gender: "남",
      },
      formData: { email: "kakao@example.com", phone: "01012345678" },
    });

    fireEvent.click(screen.getByRole("button", { name: "이메일로 가입하기" }));

    await waitFor(() => expect(storedFlow().kakao).toBeNull());
    expect(storedFlow().formData.email).toBe("");
  });
});
