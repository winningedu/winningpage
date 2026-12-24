import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider } from "@/context/SignupContext";
import { ApiError } from "@/lib/http/client";
import MemberType from "@/pages/signup/MemberType";

const kakaoMock = vi.hoisted(() => ({
  pending: {
    data: undefined as unknown,
    error: null as unknown,
    isLoading: false,
  },
}));

vi.mock("@/lib/kakao/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kakao/api")>()),
  useKakaoPending: () => kakaoMock.pending,
}));

const siteMock = vi.hoisted(() => ({
  schoolSignup: false,
  brandName: "위닝에듀",
}));

vi.mock("@/config/site", () => ({
  site: {
    get brandName() {
      return siteMock.brandName;
    },
    get features() {
      return { schoolSignup: siteMock.schoolSignup, signup: true };
    },
  },
}));

function Probe() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/signup"]}>
      <SignupProvider>
        <Routes>
          <Route path="/signup" element={<MemberType />} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </SignupProvider>
    </MemoryRouter>,
  );
}

const kakaoFlow = { kakao: true };

function pendingWith(birthDate: string) {
  kakaoMock.pending = {
    data: {
      mode: "signup",
      email: "kakao@example.com",
      phone: "01012345678",
      name: "김카카오",
      birthDate,
      gender: "male",
    },
    error: null,
    isLoading: false,
  };
}

beforeEach(() => {
  kakaoMock.pending = { data: undefined, error: null, isLoading: false };
  window.sessionStorage.clear();
  siteMock.schoolSignup = false;
  siteMock.brandName = "위닝에듀";
});

describe("MemberType 유형 선택", () => {
  it.each([
    ["학생 회원", /^학생 회원/],
    ["학부모 회원", /^학부모회원/],
  ])("%s 을 고르면 가입 방법 선택으로 간다", (_, name) => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name }));

    expect(screen.getByTestId("path")).toHaveTextContent("/signup/method");
  });
});

describe("MemberType 카카오 인증을 마치고 온 경우(로그인 화면에서 시작)", () => {
  it("유형을 골라 가입을 마무리하라는 줄을 보인다", () => {
    pendingWith("2000-01-01");
    window.sessionStorage.setItem("signup-flow", JSON.stringify(kakaoFlow));
    renderPage();

    expect(
      screen.getByText(
        "카카오 인증이 끝났어요. 회원 유형을 선택하고 가입을 마무리해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("이메일 가입 중에는 그 줄이 없다", () => {
    renderPage();
    expect(screen.queryByText(/카카오 인증이 끝났어요/)).toBeNull();
  });

  it("가입 방법 선택을 건너뛰고 학생 14세 이상은 바로 가입 폼으로 간다", () => {
    pendingWith("2000-01-01");
    window.sessionStorage.setItem("signup-flow", JSON.stringify(kakaoFlow));
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /^학생 회원/ }));

    expect(screen.getByTestId("path")).toHaveTextContent(/^\/signup\/student$/);
  });

  it("학부모는 바로 학부모 가입 폼으로 간다", () => {
    pendingWith("1980-01-01");
    window.sessionStorage.setItem("signup-flow", JSON.stringify(kakaoFlow));
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /^학부모회원/ }));

    expect(screen.getByTestId("path")).toHaveTextContent("/signup/parent");
  });
});

describe("MemberType 카카오 임시 보관이 사라진 경우", () => {
  it("카카오 모드를 끝내고 안내 줄 없이 이메일 가입처럼 가입 방법 선택으로 보낸다", async () => {
    window.sessionStorage.setItem("signup-flow", JSON.stringify(kakaoFlow));
    kakaoMock.pending = {
      data: undefined,
      error: new ApiError({
        status: 401,
        code: "KAKAO_PENDING_MISSING",
        detail: "expired",
      }),
      isLoading: false,
    };
    renderPage();

    await waitFor(() =>
      expect(screen.queryByText(/카카오 인증이 끝났어요/)).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: /^학생 회원/ }));

    expect(screen.getByTestId("path")).toHaveTextContent("/signup/method");
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("만료가 아닌 조회 실패(500)여도 카카오 모드를 끝내고 실패 문구를 알림으로 보인다", async () => {
    window.sessionStorage.setItem("signup-flow", JSON.stringify(kakaoFlow));
    kakaoMock.pending = {
      data: undefined,
      error: new ApiError({ status: 500, code: "INTERNAL", detail: "boom" }),
      isLoading: false,
    };
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
    );
    expect(screen.queryByText(/카카오 인증이 끝났어요/)).toBeNull();
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /^학생 회원/ }));

    expect(screen.getByTestId("path")).toHaveTextContent("/signup/method");
  });

  it("불러오는 동안은 안내 줄을 보이지 않고 유형 선택을 받지 않는다", () => {
    window.sessionStorage.setItem("signup-flow", JSON.stringify(kakaoFlow));
    kakaoMock.pending = { data: undefined, error: null, isLoading: true };
    renderPage();

    expect(screen.queryByText(/카카오 인증이 끝났어요/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^학생 회원/ }));

    expect(screen.queryByTestId("path")).toBeNull();
  });
});

describe("MemberType 브랜드 문구", () => {
  it("스쿨멘토는 환영 문구와 로그인 안내에 스쿨멘토를 쓴다", () => {
    siteMock.brandName = "스쿨멘토";
    renderPage();
    expect(screen.getByText("스쿨멘토에 오신 것을 환영해요")).toBeTruthy();
    expect(screen.getByText(/스쿨멘토 회원이신가요\?/)).toBeTruthy();
    expect(screen.queryByText(/위닝에듀/)).toBeNull();
  });

  it("위닝은 기존 문구를 유지한다", () => {
    renderPage();
    expect(screen.getByText("위닝에듀에 오신 것을 환영해요")).toBeTruthy();
    expect(screen.getByText(/위닝에듀 회원이신가요\?/)).toBeTruthy();
  });
});

describe("MemberType 카카오 결과 화면이 돌려보낸 안내", () => {
  function renderWithNotice(kakaoNotice: string) {
    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/signup", state: { kakaoNotice } }]}
      >
        <SignupProvider>
          <Routes>
            <Route path="/signup" element={<MemberType />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>,
    );
  }

  it("취소하고 돌아오면 취소 문구를 보인다", () => {
    renderWithNotice("cancelled");
    expect(screen.getByText("카카오 로그인을 취소했어요.")).toBeInTheDocument();
  });

  it("실패하고 돌아오면 실패 문구를 보인다", () => {
    renderWithNotice("error");
    expect(
      screen.getByText(
        "카카오 로그인 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("이메일 미인증이면 안내 창을 열고 이메일로 가입하기는 창만 닫는다", async () => {
    renderWithNotice("email_unverified");

    expect(
      await screen.findByText("카카오 계정 이메일을 확인해 주세요"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "이메일로 가입하기" }));

    await waitFor(() =>
      expect(
        screen.queryByText("카카오 계정 이메일을 확인해 주세요"),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.getByRole("button", { name: /^학생 회원/ }),
    ).toBeInTheDocument();
  });
});
