// SchoolSignup 카카오 모드: 이메일 인증과 비밀번호 없이 카카오 가입 요청 한 번으로 제출한다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider, useSignup } from "@/context/SignupContext";
import { applySignupPassword } from "@/lib/signupEmailAuth";
import { supabase } from "@/lib/supabase";
import { PHONE_MESSAGES, SUBMIT_ERRORS } from "@/pages/signup/school/copy";
import SchoolSignup from "@/pages/signup/school/SchoolSignup";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("@/pages/signup/identityVerification", () => ({
  runIdentityVerification: vi.fn(),
  fetchIdentityMobile: vi.fn(async () => ""),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: vi.fn(),
    auth: { getUser: vi.fn(), getSession: vi.fn(), setSession: vi.fn() },
  },
}));

vi.mock("@/lib/signupEmailAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/signupEmailAuth")>()),
  applySignupPassword: vi.fn(),
}));

const KAKAO_PENDING = {
  mode: "signup" as const,
  email: "kakao@example.com",
  name: "김카카오",
  phone: "01012345678",
  birthDate: "2010-03-04",
  gender: "male" as const,
};
const TENANT = { tenantId: "t-1", name: "새빛중학교", orgType: "학교" };
const KAKAO_SIGNUP_OK = {
  session: { access_token: "a", refresh_token: "r", expires_at: 1 },
  linkCode: "LINK12",
  tenantName: "새빛중학교",
};

function KakaoSeed() {
  const { startKakaoSignup } = useSignup();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만 채운다
  useEffect(() => {
    startKakaoSignup("student");
  }, []);
  return null;
}

function Probe() {
  const location = useLocation();
  const state = location.state as { kakaoNotice?: string } | null;
  return (
    <p data-testid="path">
      {location.pathname} {state?.kakaoNotice ?? ""}
    </p>
  );
}

// Node 의 Request 는 상대 URL 을 해석하지 못한다. 브라우저처럼 문서 주소를 기준으로 풀어 준다.
function stubBrowserRequest() {
  const NodeRequest = Request;
  vi.stubGlobal(
    "Request",
    class extends NodeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string" ? new URL(input, location.href) : input,
          init,
        );
      }
    },
  );
}

interface Reply {
  status?: number;
  body: unknown;
}

const calls: { url: string; body: Record<string, unknown> }[] = [];

const PENDING_OK: Reply = { body: KAKAO_PENDING };

function mockApi(kakaoSignup: Reply, pendingReply: Reply = PENDING_OK) {
  stubBrowserRequest();
  const routes: Record<string, Reply> = {
    "/api/signup/tenant-lookup": { body: TENANT },
    "/api/auth/kakao/signup": kakaoSignup,
    "/api/auth/kakao/pending": pendingReply,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) => {
      const url = new URL(input.url).pathname;
      const text = await input.clone().text();
      calls.push({ url, body: text ? JSON.parse(text) : {} });
      const reply = routes[url] ?? { status: 404, body: { code: "NOT_FOUND" } };
      const status = reply.status ?? 200;
      if (status >= 400) {
        return new Response(
          JSON.stringify({
            type: "about:blank",
            title: "error",
            status,
            detail: "서버 문구",
            ...(reply.body as object),
          }),
          { status, headers: { "content-type": "application/problem+json" } },
        );
      }
      return new Response(JSON.stringify(reply.body), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function renderKakaoSignup() {
  render(
    <SignupProvider>
      <KakaoSeed />
    </SignupProvider>,
  ).unmount();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/signup/student"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/student" element={<SchoolSignup />} />
            <Route path="*" element={<Probe />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// 약관, 소속 확인, 3단계 필수 칸을 거쳐 4단계(학부모 정보)까지 간다.
async function goToGuardian() {
  renderKakaoSignup();
  fireEvent.click(
    await screen.findByRole("checkbox", {
      name: /아래 스쿨멘토 약관 및 이용 방침에 동의합니다/,
    }),
  );
  click("다음");
  type("소속코드", "ABCDEFGH");
  click("확인");
  await screen.findByText("새빛중학교");
  click("다음");
  type("학년 *", "중2");
  type("반 *", "3");
  click("다음");
  await screen.findByLabelText("학부모 이름");
}

function kakaoSignupCall() {
  return calls.find((call) => call.url === "/api/auth/kakao/signup");
}

beforeEach(() => {
  window.sessionStorage.clear();
  calls.length = 0;
  vi.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: null },
    error: null,
  } as never);
  vi.mocked(supabase.auth.setSession).mockResolvedValue({
    error: null,
  } as never);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("SchoolSignup 카카오 모드 제출", () => {
  it("학교 가입 본문을 카카오 가입으로 보내고 완료 화면에 연결코드로 간다", async () => {
    mockApi({ body: KAKAO_SIGNUP_OK });
    await goToGuardian();

    click("건너뛰기");

    expect(
      await screen.findByRole("button", { name: "학습진단 시작하기" }),
    ).toBeInTheDocument();
    expect(kakaoSignupCall()?.body).toEqual({
      kind: "school-student",
      student: {
        name: "김카카오",
        phone: "01012345678",
        birthDate: "2010-03-04",
        gender: "남",
        tenantCode: "ABCDEFGH",
        grade: "중2",
        className: "3",
        guardianConsent: false,
        agreeService: true,
        agreePrivacy: true,
        agreeMarketing: false,
        agreePrivacyAdditional: false,
      },
    });
    expect(
      calls.some((call) => call.url === "/api/signup/school-student"),
    ).toBe(false);
    expect(supabase.auth.getUser).not.toHaveBeenCalled();
    expect(applySignupPassword).not.toHaveBeenCalled();
    const flow = JSON.parse(
      window.sessionStorage.getItem("signup-flow") ?? "{}",
    );
    expect(flow.linkCode).toBe("LINK12");
    expect(flow.signupCompleted).toBe(true);
  });

  it("학교 가입 거절 코드는 이메일 가입과 같은 단계와 문구로 보인다", async () => {
    mockApi({
      status: 409,
      body: { code: "NUMBER_TAKEN_SAME_NAME", field: "number" },
    });
    await goToGuardian();

    click("건너뛰기");

    const message = SUBMIT_ERRORS.NUMBER_TAKEN_SAME_NAME?.message ?? "";
    expect(message).not.toBe("");
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText("이름 *")).toBeInTheDocument();
  });

  it("잠긴 카카오 번호가 중복이면 3단계로 돌아가 같은 문구와 이메일로 가입하기 버튼을 보이고 누르면 카카오 모드를 끝내고 가입 방법 선택으로 간다", async () => {
    mockApi({ status: 409, body: { code: "PHONE_TAKEN" } });
    await goToGuardian();

    click("건너뛰기");

    expect(await screen.findByText(PHONE_MESSAGES.taken)).toBeInTheDocument();
    click("이메일로 가입하기");

    expect(await screen.findByTestId("path")).toHaveTextContent(
      "/signup/method",
    );
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("카카오 모드의 다른 거절에는 이메일로 가입하기 버튼을 보이지 않는다", async () => {
    mockApi({
      status: 409,
      body: { code: "NUMBER_TAKEN_SAME_NAME", field: "number" },
    });
    await goToGuardian();

    click("건너뛰기");

    await screen.findByLabelText("이름 *");
    expect(
      screen.queryByRole("button", { name: "이메일로 가입하기" }),
    ).toBeNull();
  });

  it("임시 보관이 사라졌으면 카카오 모드를 끝내고 가입 방법 선택으로 돌아간다", async () => {
    mockApi({ status: 401, body: { code: "KAKAO_PENDING_MISSING" } });
    await goToGuardian();

    click("건너뛰기");

    expect(await screen.findByTestId("path")).toHaveTextContent(
      "/signup/method error",
    );
    const flow = JSON.parse(
      window.sessionStorage.getItem("signup-flow") ?? "{}",
    );
    expect(flow.kakao).toBe(false);
  });

  it("카카오 모드인데 임시 보관 조회가 401이면 가입 방법 선택으로 돌아가고 모드를 끝낸다", async () => {
    mockApi(
      { body: KAKAO_SIGNUP_OK },
      { status: 401, body: { code: "KAKAO_PENDING_MISSING" } },
    );
    renderKakaoSignup();

    expect(await screen.findByTestId("path")).toHaveTextContent(
      "/signup/method error",
    );
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("카카오 모드인데 임시 보관 조회가 서버 오류(500)여도 가입 방법 선택으로 돌아가고 모드를 끝낸다", async () => {
    mockApi(
      { body: KAKAO_SIGNUP_OK },
      { status: 500, body: { code: "INTERNAL" } },
    );
    renderKakaoSignup();

    expect(await screen.findByTestId("path")).toHaveTextContent(
      "/signup/method error",
    );
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("새로고침 뒤 카카오 값은 저장소에 없고 임시 보관 조회로 다시 받는다", async () => {
    mockApi({ body: KAKAO_SIGNUP_OK });
    await goToGuardian();

    const stored = window.sessionStorage.getItem("signup-flow") ?? "";
    expect(JSON.parse(stored).kakao).toBe(true);
    expect(stored).not.toContain("김카카오");
    expect(stored).not.toContain("kakao@example.com");
  });

  it("가입에 성공하면 카카오 모드를 끝낸다", async () => {
    mockApi({ body: KAKAO_SIGNUP_OK });
    await goToGuardian();

    click("건너뛰기");

    await screen.findByRole("button", { name: "학습진단 시작하기" });
    expect(
      JSON.parse(window.sessionStorage.getItem("signup-flow") ?? "{}").kakao,
    ).toBe(false);
  });

  it("이미 가입이 끝났으면 성공으로 보지 않고 로그인으로 보낸다", async () => {
    mockApi({ status: 409, body: { code: "KAKAO_ALREADY_SIGNED_UP" } });
    await goToGuardian();

    click("건너뛰기");

    expect(await screen.findByTestId("path")).toHaveTextContent("/login error");
    expect(
      screen.queryByRole("button", { name: "학습진단 시작하기" }),
    ).toBeNull();
  });
});
