// 카카오 결과 화면(/login/kakao): 콜백이 보낸 result, intent 로 다음 화면을 정한다(CONTRACT 4절 표).
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { site } from "@/config/site";
import { SignupProvider } from "@/context/SignupContext";
import { ToastProvider } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  get: vi.fn(),
  setSession: vi.fn(),
}));

vi.mock("@/config/site", () => ({
  site: {
    brandName: "위닝에듀",
    features: { schoolSignup: false, signup: true },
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
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { setSession: mocks.setSession } },
}));

import KakaoLanding from "@/pages/login/KakaoLanding";

const session = {
  session: { access_token: "a", refresh_token: "r", expires_at: 1 },
};

const pendingSignup = {
  mode: "signup",
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01012345678",
  birthDate: "1980-01-02",
  gender: "male",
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

function arrive(
  query: string,
  saved: object | null = null,
  flow: object | null = null,
) {
  if (saved)
    window.sessionStorage.setItem("kakao-return", JSON.stringify(saved));
  if (flow) window.sessionStorage.setItem("signup-flow", JSON.stringify(flow));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/login/kakao?${query}`]}>
          <SignupProvider>
            <Routes>
              <Route path="/login/kakao" element={<KakaoLanding />} />
              <Route path="*" element={<Probe />} />
            </Routes>
          </SignupProvider>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function landedAt(path: string) {
  await waitFor(() =>
    expect(screen.getByTestId("path")).toHaveTextContent(path),
  );
}

function storedFlow() {
  return JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}");
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.setSession.mockResolvedValue({ error: null });
});

describe("KakaoLanding 연결된 회원(session)", () => {
  it("로그인에서 왔으면 세션을 받아 심고 기억한 redirect 로 간다", async () => {
    mocks.post.mockResolvedValue(session);
    arrive("result=session&intent=login", {
      origin: "/login?redirect=/mypage",
      redirect: "/mypage",
    });

    await landedAt("/mypage");
    expect(mocks.post).toHaveBeenCalledWith("auth/kakao/session");
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: "a",
      refresh_token: "r",
    });
  });

  it("가입에서 왔으면 홈으로 가고 이미 가입된 계정이라 로그인했다고 알린다", async () => {
    mocks.post.mockResolvedValue(session);
    arrive("result=session&intent=signup", {
      origin: "/signup/method",
      redirect: null,
    });

    await landedAt("/");
    expect(
      await screen.findByText("이미 가입된 계정이라 로그인했어요"),
    ).toBeInTheDocument();
  });

  it("세션 교환에 실패하면 출발한 화면으로 돌아가 실패를 알린다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({ status: 401, code: "KAKAO_SESSION_MISSING", detail: "x" }),
    );
    arrive("result=session&intent=login", { origin: "/login", redirect: null });

    await landedAt("/login");
    expect(screen.getByTestId("notice")).toHaveTextContent("error");
  });
});

describe("KakaoLanding 새 가입(signup)", () => {
  it("가입에서 왔으면 고른 유형의 다음 단계로 카카오 값을 채워 간다", async () => {
    mocks.get.mockResolvedValue(pendingSignup);
    arrive(
      "result=signup&intent=signup",
      { origin: "/signup/method", redirect: null },
      { memberType: "parent" },
    );

    await landedAt("/signup/parent");
    expect(mocks.get).toHaveBeenCalledWith("auth/kakao/pending", {
      signal: expect.any(AbortSignal),
    });
    expect(storedFlow().kakao).toBe(true);
    expect(storedFlow().memberType).toBe("parent");
    const raw = window.sessionStorage.getItem("signup-flow") ?? "";
    expect(raw).not.toContain("kakao@example.com");
    expect(raw).not.toContain("01012345678");
    expect(raw).not.toContain("19800102");
  });

  it("위닝 학생 14세 이상은 생년월일 화면을 건너뛰고 가입 폼으로 간다", async () => {
    mocks.get.mockResolvedValue({ ...pendingSignup, birthDate: "2000-05-05" });
    arrive(
      "result=signup&intent=signup",
      { origin: "/signup/method", redirect: null },
      { memberType: "student" },
    );

    await landedAt("/signup/student");
    expect(storedFlow().kakao).toBe(true);
    expect(storedFlow().birthDate).toBe("");
  });

  it("로그인에서 왔으면 유형 선택으로 가고 유형은 비운다", async () => {
    mocks.get.mockResolvedValue(pendingSignup);
    arrive(
      "result=signup&intent=login",
      { origin: "/login", redirect: null },
      { memberType: "parent" },
    );

    await landedAt("/signup");
    expect(screen.getByTestId("path").textContent).toBe("/signup");
    expect(storedFlow().memberType).toBeNull();
    expect(storedFlow().kakao).toBe(true);
  });

  it("임시 보관이 없으면 출발한 화면으로 돌아가 실패를 알린다", async () => {
    mocks.get.mockRejectedValue(
      new ApiError({ status: 401, code: "KAKAO_PENDING_MISSING", detail: "x" }),
    );
    arrive(
      "result=signup&intent=signup",
      { origin: "/signup/method", redirect: null },
      { memberType: "parent" },
    );

    await landedAt("/signup/method");
    expect(screen.getByTestId("notice")).toHaveTextContent("error");
    expect(storedFlow().kakao).toBe(false);
  });
});

// 이전 가입 시도가 남긴 카카오 모드가 다른 결과 뒤에도 남아 유형 선택과 폼을 잠그지 않게 한다.
describe("KakaoLanding 그 밖의 결과는 남아 있던 카카오 모드를 끝낸다", () => {
  it.each([
    ["session", "result=session&intent=login"],
    ["cancelled", "result=cancelled&intent=signup"],
    ["error", "result=error&intent=login"],
    ["email_unverified", "result=email_unverified&intent=signup"],
    ["link_required", "result=link_required&intent=login"],
    ["linked", "result=linked&intent=link"],
    ["알 수 없는 결과", "result=hacked&intent=login"],
  ])("%s", async (_, query) => {
    mocks.post.mockResolvedValue(session);
    arrive(
      query,
      { origin: "/login", redirect: null },
      { kakao: true, memberType: "student" },
    );

    await waitFor(() => expect(storedFlow().kakao).toBe(false));
  });
});

describe("KakaoLanding 그 밖의 결과", () => {
  it("같은 이메일 회원이 있으면 비밀번호 한 번 화면으로 간다", async () => {
    arrive("result=link_required&intent=login");
    await landedAt("/login/kakao/link");
  });

  it("이메일 미인증이면 출발한 화면으로 돌아가 안내 창을 띄우게 한다", async () => {
    arrive("result=email_unverified&intent=signup", {
      origin: "/signup/method",
      redirect: null,
    });

    await landedAt("/signup/method");
    expect(screen.getByTestId("notice")).toHaveTextContent("email_unverified");
  });

  it("알 수 없는 결과는 실패로 본다", async () => {
    arrive("result=hacked&intent=login", { origin: "/login", redirect: null });

    await landedAt("/login");
    expect(screen.getByTestId("notice")).toHaveTextContent("error");
  });

  it("마이페이지 연결 결과는 내 정보 탭으로 가서 토스트로 알린다", async () => {
    arrive("result=linked&intent=link");

    await landedAt("/mypage?tab=profile");
    expect(
      await screen.findByText("카카오 연결이 완료됐어요."),
    ).toBeInTheDocument();
  });
});

describe("KakaoLanding 프리미엄 사이트(COM-019)", () => {
  beforeAll(() => {
    site.features.signup = false;
  });
  afterAll(() => {
    site.features.signup = true;
  });

  it("연결된 계정이 없으면 가입 대신 안내를 띄우고 로그인으로 돌아간다", async () => {
    arrive("result=signup&intent=login", { origin: "/login", redirect: null });

    await landedAt("/login");
    expect(
      await screen.findByText("받으신 아이디와 비밀번호로 로그인해 주세요"),
    ).toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
