import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignupProvider } from "@/context/SignupContext";
import { trackEvent } from "@/lib/analytics";
import {
  checkPwnedPassword,
  PWNED_PASSWORD_MESSAGE,
} from "@/lib/pwnedPassword";
import {
  applySignupPassword,
  sendSignupEmailCode,
  verifySignupEmailCode,
} from "@/lib/signupEmailAuth";
import { supabase } from "@/lib/supabase";
import { runIdentityVerification } from "@/pages/signup/identityVerification";
import SchoolSignup from "@/pages/signup/school/SchoolSignup";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

vi.mock("@/pages/signup/identityVerification", () => ({
  runIdentityVerification: vi.fn(),
  fetchIdentityMobile: vi.fn(async () => ""),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: vi.fn(),
    auth: { getUser: vi.fn(), getSession: vi.fn() },
  },
}));

// 이메일 코드 흐름은 모듈 경계에서 대역으로 바꾼다. 상수와 문구는 실제 값을 쓴다.
vi.mock("@/lib/signupEmailAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/signupEmailAuth")>()),
  sendSignupEmailCode: vi.fn(),
  verifySignupEmailCode: vi.fn(),
  applySignupPassword: vi.fn(),
}));

// 유출 비밀번호 조회는 네트워크 대신 대역을 쓴다. 기본은 안전한 비밀번호다.
vi.mock("@/lib/pwnedPassword", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pwnedPassword")>()),
  checkPwnedPassword: vi.fn(),
}));

const VERIFIED_EMAIL = "a@b.co";

// 인증을 마친 브라우저 세션 대역. 프로필에는 아직 member_type이 없다.
function mockBrowserSession(sessionEmail: string | null = VERIFIED_EMAIL) {
  vi.mocked(supabase.auth.getUser).mockResolvedValue({
    data: { user: sessionEmail ? { id: "u-1", email: sessionEmail } : null },
    error: null,
  } as never);
  vi.mocked(supabase.auth.getSession).mockResolvedValue({
    data: {
      session: { access_token: "access", user: { id: "u-1" } },
    },
    error: null,
  } as never);
}

function LocationProbe() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

function renderSignup() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/signup/student"]}>
        <SignupProvider>
          <Routes>
            <Route path="/signup/student" element={<SchoolSignup />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </SignupProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function check(name: RegExp) {
  fireEvent.click(screen.getByRole("checkbox", { name }));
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

// 경로별 응답을 정해 두는 fetch 대역. 호출 본문은 calls에 쌓인다.
// api 클라이언트(ky)는 Request 를 넘기고 problem 바디만 오류로 읽으므로, 4xx 이상 응답은 problem 바디로 감싼다.
type Reply = { status?: number; body: unknown };
// 인증한 계정의 프로필 확인 응답. 기본은 아직 가입 전이다.
let profileStatus: { email: string | null; memberType: string | null } = {
  email: null,
  memberType: null,
};
const calls: {
  url: string;
  body: Record<string, unknown>;
  headers: Headers;
}[] = [];

function mockApi(routes: Record<string, Reply | ((body: unknown) => Reply)>) {
  stubBrowserRequest();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const url = request ? new URL(request.url).pathname : String(input);
      const text = request ? await request.clone().text() : init?.body;
      const body = text ? JSON.parse(String(text)) : {};
      calls.push({
        url,
        body,
        headers: request ? request.headers : new Headers(),
      });
      const route =
        routes[url] ??
        (url === "/api/signup/profile-status"
          ? { body: profileStatus }
          : undefined);
      const reply = typeof route === "function" ? route(body) : route;
      const status = reply?.status ?? 200;
      const payload = reply?.body ?? {};
      if (request && status >= 400) {
        return new Response(
          JSON.stringify({
            type: "about:blank",
            title: "error",
            status,
            detail: "서버 문구",
            ...(payload as object),
          }),
          { status, headers: { "content-type": "application/problem+json" } },
        );
      }
      return new Response(JSON.stringify(payload), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

// 인증번호 보내기 버튼이 이메일과 휴대폰에 하나씩 있어 입력 칸으로 짝을 찾는다.
function clickActionOf(inputLabel: string) {
  const container = screen.getByLabelText(inputLabel).parentElement;
  if (!container) throw new Error(`${inputLabel} 칸을 찾지 못했어요.`);
  fireEvent.click(within(container).getByRole("button"));
}

function agreeRequiredTerms() {
  check(/아래 스쿨멘토 약관 및 이용 방침에 동의합니다/);
  click("다음");
}

const TENANT = { tenantId: "t-1", name: "새빛중학교", orgType: "학교" };

beforeEach(() => {
  window.sessionStorage.clear();
  calls.length = 0;
  profileStatus = { email: null, memberType: null };
  vi.mocked(sendSignupEmailCode).mockReset();
  vi.mocked(verifySignupEmailCode).mockReset();
  vi.mocked(applySignupPassword).mockReset();
  vi.mocked(checkPwnedPassword).mockReset();
  vi.mocked(checkPwnedPassword).mockResolvedValue("ok");
  vi.mocked(sendSignupEmailCode).mockResolvedValue({
    state: "available",
    mode: "signup",
    resumed: false,
  });
  vi.mocked(verifySignupEmailCode).mockResolvedValue({ ok: true });
  vi.mocked(applySignupPassword).mockResolvedValue({ ok: true });
  mockBrowserSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("1단계 약관 동의", () => {
  it("학생 가입약관 V2 대로 필수 한 칸에 동의해야 다음으로 넘어간다", () => {
    renderSignup();

    const next = screen.getByRole("button", { name: "다음" });
    expect(next).toBeDisabled();

    check(/마케팅 및 광고성 정보 수신 동의/);
    check(/선택 개인정보 수집 및 이용 동의/);
    expect(next).toBeDisabled();

    check(/아래 스쿨멘토 약관 및 이용 방침에 동의합니다/);
    expect(next).toBeEnabled();
  });

  it("필수 칸은 학생 가입약관 전문, 선택 칸은 각 동의서로 이어지고 DB 전환 안내는 없다", () => {
    renderSignup();

    const linkOf = (name: RegExp) =>
      screen.getByRole("link", { name }).getAttribute("href");
    expect(linkOf(/아래 스쿨멘토 약관 및 이용 방침에 동의합니다/)).toBe(
      "/terms/student/service",
    );
    expect(linkOf(/마케팅 및 광고성 정보 수신 동의/)).toBe(
      "/terms/student/marketing",
    );
    expect(linkOf(/선택 개인정보 수집 및 이용 동의/)).toBe(
      "/privacy-additional",
    );
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    expect(screen.queryByText(/DB 전환 안내/)).not.toBeInTheDocument();
  });
});

describe("2단계 소속 확인", () => {
  it("소속코드를 확인하면 기관명이 보이고 다음 단계로 간다", async () => {
    mockApi({ "/api/signup/tenant-lookup": { body: TENANT } });
    renderSignup();
    agreeRequiredTerms();

    type("소속코드", "abcdefgh");
    click("확인");

    expect(await screen.findByText("새빛중학교")).toBeInTheDocument();
    expect(calls[0]?.body).toEqual({ code: "ABCDEFGH" });

    click("다음");
    expect(screen.getByLabelText("이름 *")).toBeInTheDocument();
  });

  it("없는 코드는 다시 확인하라고 안내하고 다음으로 넘기지 않는다", async () => {
    mockApi({
      "/api/signup/tenant-lookup": {
        status: 404,
        body: { code: "TENANT_NOT_FOUND" },
      },
    });
    renderSignup();
    agreeRequiredTerms();

    type("소속코드", "ABCDEFGH");
    click("확인");

    expect(
      await screen.findByText("소속코드를 다시 확인해 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("형식이 틀린 코드는 서버에 묻지 않고 거절한다", () => {
    mockApi({});
    renderSignup();
    agreeRequiredTerms();

    type("소속코드", "ABC");
    click("확인");

    expect(
      screen.getByText("소속코드를 다시 확인해 주세요."),
    ).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("시도 횟수를 넘기면 잠시 후 다시 하라고 안내한다", async () => {
    mockApi({
      "/api/signup/tenant-lookup": { status: 429, body: { code: "WC068" } },
    });
    renderSignup();
    agreeRequiredTerms();

    type("소속코드", "ABCDEFGH");
    click("확인");

    expect(await screen.findByText(/잠시 후 다시 시도/)).toBeInTheDocument();
  });

  it("코드를 고치면 확인 결과가 사라진다", async () => {
    mockApi({ "/api/signup/tenant-lookup": { body: TENANT } });
    renderSignup();
    agreeRequiredTerms();
    type("소속코드", "ABCDEFGH");
    click("확인");
    await screen.findByText("새빛중학교");

    type("소속코드", "ABCDEFGJ");

    expect(screen.queryByText("새빛중학교")).toBeNull();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("코드를 비우고 다음을 누르면 확인 창이 뜨고 기타 소속으로 가입할 수 있다", () => {
    renderSignup();
    agreeRequiredTerms();

    click("다음");

    expect(
      screen.getByText(
        "소속코드를 모르시나요? 담당 선생님께 먼저 확인해 주세요",
      ),
    ).toBeInTheDocument();

    click("기타 소속으로 가입");

    expect(screen.getByLabelText("이름 *")).toBeInTheDocument();
  });

  it("확인 창에서 코드 입력하기를 누르면 창만 닫힌다", () => {
    renderSignup();
    agreeRequiredTerms();
    click("다음");

    click("코드 입력하기");

    expect(
      screen.queryByText(
        "소속코드를 모르시나요? 담당 선생님께 먼저 확인해 주세요",
      ),
    ).toBeNull();
    expect(screen.getByLabelText("소속코드")).toBeInTheDocument();
  });
});

const SEND_OK = {
  body: { expires_in: 180, cooldown: 60, dry_run: false, channel: "sms" },
};
const VERIFY_OK = { body: { verified: true } };
const SIGNUP_OK = {
  body: { linkCode: "LINK12", tenantName: "새빛중학교" },
};

// 소속을 확인한 뒤 3단계까지 간다. orgType으로 학교와 학원을 가른다.
async function goToStudentInfo(orgType = "학교") {
  mockApi({
    "/api/signup/tenant-lookup": { body: { ...TENANT, orgType } },
    "/api/send-phone-code": SEND_OK,
    "/api/verify-phone-code": VERIFY_OK,
    "/api/signup/school-student": SIGNUP_OK,
  });
  renderSignup();
  agreeRequiredTerms();
  type("소속코드", "ABCDEFGH");
  click("확인");
  await screen.findByText("새빛중학교");
  click("다음");
}

describe("3단계 학생 정보 칸", () => {
  it("학교 소속은 학년, 반, 번호를 받고 그룹은 숨긴다", async () => {
    await goToStudentInfo("학교");

    for (const label of [
      "이름 *",
      "비밀번호 *",
      "비밀번호 확인 *",
      "이메일 *",
      "이메일 인증번호",
      "휴대폰번호 *",
      "생년월일 *",
      "성별 *",
      "학년 *",
      "반 *",
      "번호(선택)",
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.queryByLabelText("그룹(선택)")).toBeNull();
    expect(screen.queryByLabelText("아이디")).toBeNull();
    expect(
      screen.getByText("학년, 반, 번호는 선생님 화면의 반 편성에 쓰여요."),
    ).toBeInTheDocument();
  });

  it("학원 소속은 그룹 칸이 보인다", async () => {
    await goToStudentInfo("학원");

    expect(screen.getByLabelText("그룹(선택)")).toBeInTheDocument();
    expect(screen.getByLabelText("반 *")).toBeInTheDocument();
  });

  it("기타 소속은 학년만 받고 그룹, 반, 번호를 숨긴다", () => {
    renderSignup();
    agreeRequiredTerms();
    click("다음");
    click("기타 소속으로 가입");

    expect(screen.getByLabelText("학년 *")).toBeInTheDocument();
    expect(screen.queryByLabelText("그룹(선택)")).toBeNull();
    expect(screen.queryByLabelText("반 *")).toBeNull();
    expect(screen.queryByLabelText("번호(선택)")).toBeNull();
  });

  it.each(["학교", "학원"])(
    "%s 의 반 칸은 글자도 그대로 받는다",
    async (orgType) => {
      await goToStudentInfo(orgType);

      type("반 *", "A반");

      expect(screen.getByLabelText("반 *")).toHaveValue("A반");
      expect(screen.getByLabelText("반 *")).not.toHaveAttribute("inputmode");
    },
  );

  it("14세 미만에게도 성별을 받는다", async () => {
    await goToStudentInfo();

    type("생년월일 *", "20180304");

    expect(screen.getByLabelText("성별 *")).toBeInTheDocument();
  });
});

describe("3단계 이메일 인증", () => {
  it("이메일이 휴대폰번호보다 위에 있다", async () => {
    await goToStudentInfo();

    const email = screen.getByLabelText("이메일 *");
    const phone = screen.getByLabelText("휴대폰번호 *");

    expect(
      email.compareDocumentPosition(phone) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("인증번호를 보내고, 6자리를 넣으면 바로 검증해 인증을 마친다", async () => {
    await goToStudentInfo();
    type("이름 *", "김학생");
    type("비밀번호 *", "abc123!");

    type("이메일 *", "A@B.co ");
    clickActionOf("이메일 *");

    expect(
      await screen.findByText("입력한 이메일로 인증코드를 발송했습니다."),
    ).toBeInTheDocument();
    expect(sendSignupEmailCode).toHaveBeenCalledWith({
      email: "a@b.co",
      name: "김학생",
      memberType: "student",
    });

    type("이메일 인증번호", "123456");

    expect(
      await screen.findByText("이메일 인증이 완료되었습니다."),
    ).toBeInTheDocument();
    expect(verifySignupEmailCode).toHaveBeenCalledWith({
      email: "a@b.co",
      token: "123456",
      mode: "signup",
    });
    expect(screen.getByLabelText("이메일 인증번호")).toBeDisabled();
  });

  it("형식이 틀린 이메일은 보내지 않는다", async () => {
    await goToStudentInfo();

    type("이메일 *", "abc");
    clickActionOf("이메일 *");

    expect(
      screen.getByText("이메일을 올바르게 입력해 주세요."),
    ).toBeInTheDocument();
    expect(sendSignupEmailCode).not.toHaveBeenCalled();
  });

  it("이미 가입된 이메일(taken)이면 알려 주고 인증번호 칸을 열지 않는다", async () => {
    vi.mocked(sendSignupEmailCode).mockResolvedValue({ state: "taken" });
    await goToStudentInfo();

    type("이메일 *", "a@b.co");
    clickActionOf("이메일 *");

    expect(
      await screen.findByText(
        "이미 가입된 이메일입니다. 로그인 페이지에서 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("이메일 인증번호")).toBeDisabled();
  });

  it("보낸 직후에는 재발송이 쿨타임으로 막히고, 남은 시간을 보여 준다", async () => {
    await goToStudentInfo();

    type("이메일 *", "a@b.co");
    clickActionOf("이메일 *");
    await screen.findByText("입력한 이메일로 인증코드를 발송했습니다.");

    const container = screen.getByLabelText("이메일 *").parentElement;
    const button = within(container as HTMLElement).getByRole("button");
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveTextContent(/초 후 재발송/);
    expect(sendSignupEmailCode).toHaveBeenCalledTimes(1);
  });

  it("틀린 인증번호는 알려 주고 인증을 마치지 않는다", async () => {
    vi.mocked(verifySignupEmailCode).mockResolvedValue({
      error: new Error("bad"),
    });
    await goToStudentInfo();
    type("이메일 *", "a@b.co");
    clickActionOf("이메일 *");
    await screen.findByText("입력한 이메일로 인증코드를 발송했습니다.");

    type("이메일 인증번호", "123456");

    expect(await screen.findByText("인증번호가 틀립니다.")).toBeInTheDocument();
    expect(screen.getByLabelText("이메일 인증번호")).toBeEnabled();
  });

  it("인증한 계정이 이미 회원 프로필을 가졌으면 인증으로 인정하지 않는다", async () => {
    profileStatus = { email: "a@b.co", memberType: "student" };
    await goToStudentInfo();
    type("이메일 *", "a@b.co");
    clickActionOf("이메일 *");
    await screen.findByText("입력한 이메일로 인증코드를 발송했습니다.");

    type("이메일 인증번호", "123456");

    expect(
      await screen.findByText(
        "이미 가입된 이메일입니다. 로그인 페이지에서 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("이메일 인증이 완료되었습니다.")).toBeNull();
  });

  it("인증 뒤에 이메일을 고치면 인증이 풀린다", async () => {
    await goToStudentInfo();
    type("이메일 *", "a@b.co");
    clickActionOf("이메일 *");
    await screen.findByText("입력한 이메일로 인증코드를 발송했습니다.");
    type("이메일 인증번호", "123456");
    await screen.findByText("이메일 인증이 완료되었습니다.");

    type("이메일 *", "c@d.co");

    expect(screen.queryByText("이메일 인증이 완료되었습니다.")).toBeNull();
    expect(screen.getByLabelText("이메일 인증번호")).toBeDisabled();
    expect(screen.getByLabelText("이메일 인증번호")).toHaveValue("");
  });
});

describe("3단계 휴대폰 인증", () => {
  it("인증번호는 소속을 실어 보내고, 6자리를 넣으면 바로 검증한다", async () => {
    await goToStudentInfo();
    calls.length = 0;
    mockApi({
      "/api/send-phone-code": {
        body: { expires_in: 180, cooldown: 60, dry_run: false, channel: "sms" },
      },
      "/api/verify-phone-code": { body: { verified: true } },
    });

    type("휴대폰번호 *", "01012345678");
    clickActionOf("휴대폰번호 *");
    await waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]?.body).toEqual({
      phone: "01012345678",
      purpose: "signup",
      tenant_code: "ABCDEFGH",
    });

    type("휴대폰 인증번호", "123456");

    expect(
      await screen.findByText("전화번호 인증이 완료되었습니다."),
    ).toBeInTheDocument();
    expect(calls[1]?.body).toEqual({
      phone: "01012345678",
      code: "123456",
      purpose: "signup",
    });
  });

  it("이미 가입한 번호면 아이디 찾기로 안내한다", async () => {
    await goToStudentInfo();
    mockApi({
      "/api/send-phone-code": {
        status: 409,
        body: { code: "phone_taken" },
      },
    });

    type("휴대폰번호 *", "01012345678");
    clickActionOf("휴대폰번호 *");

    expect(
      await screen.findByText(
        "이미 가입한 번호예요. 아이디 찾기에서 확인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "아이디 찾기" })).toHaveAttribute(
      "href",
      "/login/find-id",
    );
    expect(screen.getByLabelText("휴대폰 인증번호")).toBeDisabled();
  });

  it("기타 소속은 catch_all로 보낸다", async () => {
    mockApi({
      "/api/send-phone-code": {
        body: { expires_in: 180, cooldown: 60, dry_run: false, channel: "sms" },
      },
    });
    renderSignup();
    agreeRequiredTerms();
    click("다음");
    click("기타 소속으로 가입");

    type("휴대폰번호 *", "01012345678");
    clickActionOf("휴대폰번호 *");
    await waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]?.body).toEqual({
      phone: "01012345678",
      purpose: "signup",
      catch_all: true,
    });
  });

  it("소속코드를 바꾸면 인증을 다시 받아야 한다", async () => {
    await goToStudentInfo();
    mockApi({
      "/api/send-phone-code": {
        body: { expires_in: 180, cooldown: 60, dry_run: false, channel: "sms" },
      },
      "/api/verify-phone-code": { body: { verified: true } },
      "/api/signup/tenant-lookup": { body: { ...TENANT, tenantId: "t-2" } },
    });
    type("휴대폰번호 *", "01012345678");
    clickActionOf("휴대폰번호 *");
    await waitFor(() =>
      expect(screen.getByLabelText("휴대폰 인증번호")).toBeEnabled(),
    );
    type("휴대폰 인증번호", "123456");
    await screen.findByText("전화번호 인증이 완료되었습니다.");

    click("이전");
    type("소속코드", "ABCDEFGJ");
    click("확인");
    await screen.findByText("새빛중학교");
    click("다음");

    expect(screen.queryByText("전화번호 인증이 완료되었습니다.")).toBeNull();
    expect(screen.getByLabelText("휴대폰 인증번호")).toBeDisabled();
  });
});

// 이메일로 인증번호를 받아 6자리를 넣고 인증을 마친다.
async function verifyEmail(email = VERIFIED_EMAIL) {
  type("이메일 *", email);
  clickActionOf("이메일 *");
  await waitFor(() =>
    expect(screen.getByLabelText("이메일 인증번호")).toBeEnabled(),
  );
  type("이메일 인증번호", "123456");
  await screen.findByText("이메일 인증이 완료되었습니다.");
}

// 3단계의 모든 필수 칸을 올바르게 채운다(14세 이상, 학교 소속).
async function fillValidStudent() {
  type("이름 *", "김학생");
  type("비밀번호 *", "abc123!");
  type("비밀번호 확인 *", "abc123!");
  await verifyEmail();
  type("휴대폰번호 *", "01012345678");
  clickActionOf("휴대폰번호 *");
  await waitFor(() =>
    expect(screen.getByLabelText("휴대폰 인증번호")).toBeEnabled(),
  );
  type("휴대폰 인증번호", "123456");
  await screen.findByText("전화번호 인증이 완료되었습니다.");
  type("생년월일 *", "20100304");
  type("성별 *", "남");
  type("학년 *", "중2");
  if (screen.queryByLabelText("반 *")) type("반 *", "3");
}

describe("3단계 다음 버튼", () => {
  it("필수 칸을 모두 올바르게 채워야 켜진다", async () => {
    await goToStudentInfo();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();

    await fillValidStudent();

    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();
  });

  it("비밀번호 확인이 다르면 알려 주고 막는다", async () => {
    await goToStudentInfo();
    await fillValidStudent();

    type("비밀번호 확인 *", "abc123?");

    expect(screen.getByText("비밀번호가 서로 달라요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("이메일 인증을 마치지 않으면 막는다", async () => {
    await goToStudentInfo();
    await fillValidStudent();

    type("이메일 *", "c@d.co");

    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("번호는 1에서 99 사이가 아니면 막는다", async () => {
    await goToStudentInfo();
    await fillValidStudent();

    type("번호(선택)", "0");

    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });
});

describe("3단계 유출된 비밀번호", () => {
  it("비밀번호 칸을 벗어났을 때 유출된 비밀번호면 칸 아래에 알려 준다", async () => {
    vi.mocked(checkPwnedPassword).mockResolvedValue("pwned");
    await goToStudentInfo();

    type("비밀번호 *", "abc123!");
    expect(screen.queryByText(PWNED_PASSWORD_MESSAGE)).toBeNull();
    fireEvent.blur(screen.getByLabelText("비밀번호 *"));

    expect(await screen.findByText(PWNED_PASSWORD_MESSAGE)).toBeInTheDocument();
  });
});

describe("3단계 유출된 비밀번호 다음 단계", () => {
  it("칸을 벗어나지 않고 다음을 눌러도 유출된 비밀번호면 3단계에 머문다", async () => {
    await goToStudentInfo();
    await fillValidStudent();
    vi.mocked(checkPwnedPassword).mockResolvedValue("pwned");

    click("다음");

    expect(await screen.findByText(PWNED_PASSWORD_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText("이름 *")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "건너뛰기" })).toBeNull();
  });

  it("조회가 실패해도 다음으로 넘어간다", async () => {
    await goToStudentInfo();
    await fillValidStudent();
    vi.mocked(checkPwnedPassword).mockResolvedValue("unknown");

    click("다음");

    expect(
      await screen.findByRole("button", { name: "건너뛰기" }),
    ).toBeInTheDocument();
  });
});

describe("3단계 만 14세 미만", () => {
  async function fillUnder14Student() {
    type("이름 *", "김학생");
    type("비밀번호 *", "abc123!");
    type("비밀번호 확인 *", "abc123!");
    await verifyEmail();
    type("생년월일 *", "20180304");
    type("성별 *", "여");
    type("학년 *", "중1");
    type("반 *", "3");
  }

  it("PASS 본인인증을 마치면 본인 휴대폰 없이도 다음으로 갈 수 있다", async () => {
    vi.stubEnv("VITE_UNDER14_SIGNUP_ENABLED", "true");
    vi.mocked(runIdentityVerification).mockResolvedValue({
      ok: true,
      requestId: "req-1",
      isUnder14: true,
      age: 8,
      mobile: "01099998888",
    });
    await goToStudentInfo();
    await fillUnder14Student();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();

    click("PASS 간편 인증");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "다음" })).toBeEnabled(),
    );
    expect(runIdentityVerification).toHaveBeenCalledWith({
      purpose: "under14_guardian",
    });
    vi.unstubAllEnvs();
  });

  it("14세 미만 가입이 닫힌 배포에서는 안내하고 막는다", async () => {
    vi.stubEnv("VITE_UNDER14_SIGNUP_ENABLED", "false");
    await goToStudentInfo();
    await fillUnder14Student();

    expect(
      screen.getByText("만 14세 이상만 가입할 수 있습니다."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "PASS 간편 인증" })).toBeNull();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
    vi.unstubAllEnvs();
  });
});

async function goToGuardian() {
  await goToStudentInfo();
  await fillValidStudent();
  click("다음");
  await screen.findByLabelText("학부모 이름");
}

describe("4단계 학부모 정보", () => {
  it("비워 두고 건너뛸 수 있고, 번호를 적었다면 인증해야 다음으로 간다", async () => {
    await goToGuardian();

    expect(
      screen.getByRole("button", { name: "건너뛰기" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();

    type("학부모 휴대폰번호", "01055556666");

    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();

    click("인증번호 보내기");
    await waitFor(() =>
      expect(screen.getByLabelText("학부모 인증번호")).toBeEnabled(),
    );
    type("학부모 인증번호", "123456");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "다음" })).toBeEnabled(),
    );
    expect(calls.at(-2)?.body).toEqual({
      phone: "01055556666",
      purpose: "guardian_signup",
    });
  });

  it("14세 미만은 건너뛸 수 없고, PASS 번호가 잠겨 있고, 수집 동의가 필요하다", async () => {
    vi.stubEnv("VITE_UNDER14_SIGNUP_ENABLED", "true");
    vi.mocked(runIdentityVerification).mockResolvedValue({
      ok: true,
      requestId: "req-1",
      isUnder14: true,
      age: 8,
      mobile: "01099998888",
    });
    await goToStudentInfo();
    type("이름 *", "김학생");
    type("비밀번호 *", "abc123!");
    type("비밀번호 확인 *", "abc123!");
    await verifyEmail();
    type("생년월일 *", "20180304");
    type("성별 *", "여");
    type("학년 *", "중1");
    type("반 *", "3");
    click("PASS 간편 인증");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "다음" })).toBeEnabled(),
    );
    click("다음");
    await screen.findByLabelText("학부모 이름");

    expect(screen.queryByRole("button", { name: "건너뛰기" })).toBeNull();
    await waitFor(() =>
      expect(screen.getByLabelText("학부모 휴대폰번호")).toHaveValue(
        "010-9999-8888",
      ),
    );
    expect(screen.getByLabelText("학부모 휴대폰번호")).toBeDisabled();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();

    check(/법정대리인 정보를 학부모 정보로 수집합니다/);

    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();
    vi.unstubAllEnvs();
  });

  it("이전으로 돌아가도 입력한 값이 남는다", async () => {
    await goToGuardian();
    type("학부모 이름", "김부모");

    click("이전");

    expect(screen.getByLabelText("이름 *")).toHaveValue("김학생");
    expect(screen.getByLabelText("이메일 *")).toHaveValue(VERIFIED_EMAIL);

    click("다음");
    await screen.findByLabelText("학부모 이름");

    expect(screen.getByLabelText("학부모 이름")).toHaveValue("김부모");
  });
});

function lastCall(url: string) {
  return calls.filter((call) => call.url === url).at(-1);
}

// 마지막 제출 요청의 머리글.
function lastHeaders() {
  return lastCall("/api/signup/school-student")?.headers;
}

describe("가입 제출과 5단계 완료", () => {
  it("가입이 끝나면 signup_complete 이벤트를 school_student로 보낸다", async () => {
    await goToGuardian();
    type("학부모 이름", "김부모");

    click("건너뛰기");

    await screen.findByRole("button", { name: "학습진단 시작하기" });
    expect(trackEvent).toHaveBeenCalledWith("signup_complete", {
      member_type: "school_student",
    });
  });

  it("학부모 정보를 건너뛰면 학생 정보만 보내고 완료 화면을 보인다", async () => {
    await goToGuardian();
    type("학부모 이름", "김부모");

    click("건너뛰기");

    expect(
      await screen.findByRole("button", { name: "학습진단 시작하기" }),
    ).toBeInTheDocument();
    expect(lastCall("/api/signup/school-student")?.body).toEqual({
      name: "김학생",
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
    });
    expect(
      screen.getByRole("button", { name: "서비스 둘러보기" }),
    ).toBeInTheDocument();
  });

  it("비밀번호를 계정에 반영한 뒤, 브라우저 세션 토큰을 Bearer로 실어 보낸다", async () => {
    await goToGuardian();

    click("건너뛰기");

    await screen.findByRole("button", { name: "학습진단 시작하기" });
    expect(applySignupPassword).toHaveBeenCalledWith("abc123!");
    expect(lastHeaders()?.get("authorization")).toBe("Bearer access");
    expect(
      vi.mocked(applySignupPassword).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(globalThis.fetch).mock.invocationCallOrder.at(-1) as number,
    );
  });

  it("세션 이메일이 인증한 이메일과 다르면 보내지 않고 3단계에서 인증을 다시 받게 한다", async () => {
    await goToGuardian();
    mockBrowserSession("other@b.co");
    calls.length = 0;

    click("건너뛰기");

    expect(
      await screen.findByText("이메일 인증을 다시 진행해 주세요."),
    ).toBeInTheDocument();
    expect(lastCall("/api/signup/school-student")).toBeUndefined();
    expect(applySignupPassword).not.toHaveBeenCalled();
    expect(screen.getByLabelText("이메일 인증번호")).toBeDisabled();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("세션이 없어도 같은 안내로 3단계에 돌려보낸다", async () => {
    await goToGuardian();
    mockBrowserSession(null);

    click("건너뛰기");

    expect(
      await screen.findByText("이메일 인증을 다시 진행해 주세요."),
    ).toBeInTheDocument();
  });

  it("새로고침으로 비밀번호가 비어 있으면 세션이 살아 있어도 보내지 않고 3단계에서 인증을 다시 받게 한다", async () => {
    window.sessionStorage.setItem(
      "signup-flow",
      JSON.stringify({
        schoolStep: 4,
        tenant: {
          isCatchAll: false,
          id: "t-1",
          name: "새빛중학교",
          orgType: "학교",
        },
        formData: { email: VERIFIED_EMAIL },
        verification: { email: { verified: true } },
      }),
    );
    mockApi({ "/api/signup/school-student": SIGNUP_OK });
    renderSignup();

    click("건너뛰기");

    expect(
      await screen.findByText("이메일 인증을 다시 진행해 주세요."),
    ).toBeInTheDocument();
    expect(applySignupPassword).not.toHaveBeenCalled();
    expect(lastCall("/api/signup/school-student")).toBeUndefined();
    expect(screen.getByLabelText("이메일 인증번호")).toBeDisabled();
  });

  it("비밀번호를 계정에 반영하지 못하면 가입을 보내지 않고 오류를 보인다", async () => {
    await goToGuardian();
    vi.mocked(applySignupPassword).mockResolvedValue({
      error: new Error("fail"),
    });
    calls.length = 0;

    click("건너뛰기");

    expect(
      await screen.findByText(
        "가입 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(lastCall("/api/signup/school-student")).toBeUndefined();
  });

  it("비밀번호가 약하다고 거절되면 3단계의 비밀번호 칸을 다시 확인하게 한다", async () => {
    await goToGuardian();
    vi.mocked(applySignupPassword).mockResolvedValue({
      error: Object.assign(new Error("weak"), { code: "weak_password" }),
    });
    calls.length = 0;

    click("건너뛰기");

    expect(
      await screen.findByText("비밀번호 칸을 다시 확인해 주세요."),
    ).toBeInTheDocument();
    expect(lastCall("/api/signup/school-student")).toBeUndefined();
    expect(screen.getByLabelText("이름 *")).toBeInTheDocument();
  });

  it("유출된 비밀번호라고 거절되면 3단계 비밀번호 칸에 유출 문구를 보인다", async () => {
    await goToGuardian();
    vi.mocked(applySignupPassword).mockResolvedValue({
      error: Object.assign(new Error("pwned"), {
        code: "weak_password",
        reasons: ["pwned"],
      }),
    });
    calls.length = 0;

    click("건너뛰기");

    expect(await screen.findByText(PWNED_PASSWORD_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText("비밀번호 칸을 다시 확인해 주세요.")).toBeNull();
    expect(lastCall("/api/signup/school-student")).toBeUndefined();
    expect(screen.getByLabelText("이름 *")).toBeInTheDocument();

    type("비밀번호 *", "abc123?");
    expect(screen.queryByText(PWNED_PASSWORD_MESSAGE)).toBeNull();
  });

  it("이미 가입이 끝난 상태(ALREADY_SIGNED_UP)는 성공으로 보고 완료 화면을 보인다", async () => {
    await goToGuardian();
    mockApi({
      "/api/signup/school-student": {
        status: 409,
        body: { code: "ALREADY_SIGNED_UP" },
      },
    });

    click("건너뛰기");

    expect(
      await screen.findByRole("button", { name: "학습진단 시작하기" }),
    ).toBeInTheDocument();
  });

  it("학부모 정보를 채워 다음을 누르면 함께 보낸다", async () => {
    await goToGuardian();
    type("학부모 이름", "김부모");
    type("관계", "어머니");
    type("학부모 휴대폰번호", "01055556666");
    click("인증번호 보내기");
    await waitFor(() =>
      expect(screen.getByLabelText("학부모 인증번호")).toBeEnabled(),
    );
    type("학부모 인증번호", "123456");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "다음" })).toBeEnabled(),
    );

    click("다음");

    await screen.findByRole("button", { name: "학습진단 시작하기" });
    expect(lastCall("/api/signup/school-student")?.body).toMatchObject({
      guardianName: "김부모",
      guardianPhone: "01055556666",
      guardianRelation: "어머니",
      guardianConsent: false,
    });
  });

  it("완료 화면은 학생 고유코드를 학부모님께 알려 주도록 안내한다", async () => {
    vi.stubEnv("VITE_CHILD_LINK_ENABLED", "true");
    await goToGuardian();
    click("건너뛰기");
    await screen.findByRole("button", { name: "서비스 둘러보기" });

    expect(
      screen.getByText(/학생 고유코드를 학부모님께 알려주면/),
    ).toBeInTheDocument();
    vi.unstubAllEnvs();
  });

  it("완료 화면의 서비스 둘러보기는 홈으로 간다", async () => {
    await goToGuardian();
    click("건너뛰기");
    await screen.findByRole("button", { name: "서비스 둘러보기" });

    click("서비스 둘러보기");

    expect(screen.getByTestId("path")).toHaveTextContent("/");
  });

  it("14세 미만은 PASS 요청번호와 수집 동의를 함께 보낸다", async () => {
    vi.stubEnv("VITE_UNDER14_SIGNUP_ENABLED", "true");
    vi.mocked(runIdentityVerification).mockResolvedValue({
      ok: true,
      requestId: "req-1",
      isUnder14: true,
      age: 8,
      mobile: "01099998888",
    });
    await goToStudentInfo();
    type("이름 *", "김학생");
    type("비밀번호 *", "abc123!");
    type("비밀번호 확인 *", "abc123!");
    await verifyEmail();
    type("생년월일 *", "20180304");
    type("성별 *", "여");
    type("학년 *", "중1");
    type("반 *", "3");
    click("PASS 간편 인증");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "다음" })).toBeEnabled(),
    );
    click("다음");
    await screen.findByLabelText("학부모 이름");
    check(/법정대리인 정보를 학부모 정보로 수집합니다/);

    click("다음");

    await screen.findByRole("button", { name: "학습진단 시작하기" });
    const body = lastCall("/api/signup/school-student")?.body;
    expect(body).toMatchObject({
      birthDate: "2018-03-04",
      gender: "여",
      guardianPhone: "01099998888",
      guardianConsent: true,
      identityRequestId: "req-1",
    });
    expect(body).not.toHaveProperty("phone");
    vi.unstubAllEnvs();
  });

  it("학원 소속은 그룹, 반, 번호를 함께 보낸다", async () => {
    await goToStudentInfo("학원");
    await fillValidStudent();
    type("그룹(선택)", "심화반");
    type("번호(선택)", "7");
    click("다음");
    await screen.findByLabelText("학부모 이름");
    click("건너뛰기");
    await screen.findByRole("button", { name: "학습진단 시작하기" });
    expect(lastCall("/api/signup/school-student")?.body).toMatchObject({
      tenantCode: "ABCDEFGH",
      groupName: "심화반",
      className: "3",
      number: 7,
    });
  });
});

describe("기타 소속 가입", () => {
  it("소속, 반, 번호 없이 가입을 보낸다", async () => {
    mockApi({
      "/api/send-phone-code": SEND_OK,
      "/api/verify-phone-code": VERIFY_OK,
      "/api/signup/school-student": SIGNUP_OK,
    });
    renderSignup();
    agreeRequiredTerms();
    click("다음");
    click("기타 소속으로 가입");
    await fillValidStudent();
    click("다음");
    await screen.findByLabelText("학부모 이름");

    click("건너뛰기");

    await screen.findByRole("button", { name: "학습진단 시작하기" });
    const body = lastCall("/api/signup/school-student")?.body;
    expect(body).toMatchObject({ tenantCode: null, grade: "중2" });
    expect(body).not.toHaveProperty("className");
    expect(body).not.toHaveProperty("number");
    expect(body).not.toHaveProperty("groupName");
  });
});

describe("제출 오류는 해당 칸이 있는 단계로 돌려보낸다", () => {
  async function submitWithError(status: number, code: string) {
    await goToGuardian();
    mockApi({ "/api/signup/school-student": { status, body: { code } } });
    click("건너뛰기");
  }

  it("같은 이름의 번호 중복", async () => {
    await submitWithError(409, "NUMBER_TAKEN_SAME_NAME");

    expect(
      await screen.findByText("이미 가입 내역이 있습니다. 재확인해 주세요"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("반 *")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "온라인문의" })).toHaveAttribute(
      "href",
      "https://pf.kakao.com/_EfjwX",
    );
    expect(screen.getByText(/정보가 맞는데 계속 막히면/)).toBeInTheDocument();
  });

  it("다른 이름의 번호 중복", async () => {
    await submitWithError(409, "NUMBER_TAKEN_OTHER");

    expect(
      await screen.findByText(
        "동일한 학년, 반, 번호의 학생이 이미 존재합니다. 학년, 반, 번호를 다시 확인해 주세요",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "온라인문의" }),
    ).toBeInTheDocument();
  });

  it("등록되지 않은 그룹", async () => {
    await submitWithError(400, "WC080");

    expect(
      await screen.findByText("등록되지 않은 그룹이에요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("학년 *")).toBeInTheDocument();
  });

  it.each([
    [401, "UNAUTHENTICATED"],
    [403, "EMAIL_NOT_VERIFIED"],
  ])(
    "%s %s 는 3단계에서 이메일 인증을 다시 받게 한다",
    async (status, code) => {
      await submitWithError(status, code);

      expect(
        await screen.findByText("이메일 인증을 다시 진행해 주세요."),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("이메일 인증번호")).toBeDisabled();
      expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
    },
  );

  it("그 사이 쓰인 번호는 아이디 찾기로 안내하고 다시 인증하게 한다", async () => {
    await submitWithError(409, "PHONE_TAKEN");

    expect(
      await screen.findByText(
        "이미 가입한 번호예요. 아이디 찾기에서 확인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "아이디 찾기" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("휴대폰 인증번호")).toBeDisabled();
  });

  it("이미 쓰는 이메일은 다른 이메일을 쓰라고 안내한다", async () => {
    await submitWithError(409, "EMAIL_TAKEN");

    expect(
      await screen.findByText(/다른 이메일을 입력해 주세요/),
    ).toBeInTheDocument();
  });

  it("서버가 소속코드를 못 찾으면 2단계로 돌려보낸다", async () => {
    await submitWithError(404, "TENANT_NOT_FOUND");

    expect(
      await screen.findByText("소속코드를 다시 확인해 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("소속코드")).toBeInTheDocument();
  });

  it("반이 빠졌다는 오류는 3단계로 돌려보낸다", async () => {
    await submitWithError(400, "CLASS_REQUIRED");

    expect(await screen.findByText("반을 입력해 주세요.")).toBeInTheDocument();
    expect(screen.getByLabelText("반 *")).toBeInTheDocument();
  });

  it("본인인증이 빠졌다는 오류는 3단계로 돌려보낸다", async () => {
    await submitWithError(400, "IDENTITY_REQUIRED");

    expect(
      await screen.findByText("법정대리인 본인인증을 완료해 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("이름 *")).toBeInTheDocument();
  });

  it("휴대폰 인증이 빠졌다는 오류는 3단계에서 다시 인증하게 한다", async () => {
    await submitWithError(400, "PHONE_NOT_VERIFIED");

    expect(
      await screen.findByText("전화번호 인증을 완료해 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("휴대폰 인증번호")).toBeDisabled();
  });

  it("교착이나 대기 시간 초과(TRY_AGAIN)는 4단계에서 잠시 뒤 다시 시도하라고 안내하고 입력값은 그대로 둔다", async () => {
    await submitWithError(409, "TRY_AGAIN");

    expect(
      await screen.findByText(
        "지금 처리 중인 작업이 있어요. 잠시 뒤 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("학부모 이름")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "건너뛰기" })).toBeEnabled();
  });

  it("학부모 휴대폰 인증이 빠졌다는 오류는 4단계에 머문다", async () => {
    await submitWithError(400, "GUARDIAN_PHONE_NOT_VERIFIED");

    expect(
      await screen.findByText("학부모 핸드폰 인증을 완료해 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("학부모 이름")).toBeInTheDocument();
  });

  it("학부모 휴대폰 인증이 빠졌다는 오류는 학부모 번호 인증도 다시 받게 한다", async () => {
    await goToGuardian();
    type("학부모 휴대폰번호", "01055556666");
    click("인증번호 보내기");
    await waitFor(() =>
      expect(screen.getByLabelText("학부모 인증번호")).toBeEnabled(),
    );
    type("학부모 인증번호", "123456");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "다음" })).toBeEnabled(),
    );
    mockApi({
      "/api/signup/school-student": {
        status: 400,
        body: { code: "GUARDIAN_PHONE_NOT_VERIFIED" },
      },
    });

    click("다음");

    expect(
      await screen.findByText("학부모 핸드폰 인증을 완료해 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("학부모 인증번호")).toBeDisabled();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
  });

  it("소속코드 시도 한도(WC068)는 2단계로 돌려보내 너무 많이 시도했다고 안내한다", async () => {
    await submitWithError(429, "WC068");

    expect(
      await screen.findByText(
        "소속코드 확인을 너무 많이 시도했어요. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("소속코드")).toBeInTheDocument();
  });

  it.each([
    ["tenantCode", "소속코드", "소속코드"],
    ["email", "이메일 칸을 다시 확인해 주세요.", "이름 *"],
    [
      "guardianPhone",
      "학부모 휴대폰번호 칸을 다시 확인해 주세요.",
      "학부모 이름",
    ],
  ])(
    "VALIDATION 칸 %s 는 그 칸이 있는 단계로 돌려보낸다",
    async (field, message, label) => {
      await goToGuardian();
      mockApi({
        "/api/signup/school-student": {
          status: 400,
          body: { code: "VALIDATION", field },
        },
      });
      click("건너뛰기");

      expect(
        await screen.findByText(
          field === "tenantCode" ? "소속코드를 다시 확인해 주세요." : message,
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    },
  );

  it("그 밖의 오류는 4단계에 머물며 다시 시도하게 한다", async () => {
    await submitWithError(500, "WHATEVER");

    expect(
      await screen.findByText(
        "가입 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("학부모 이름")).toBeInTheDocument();
  });
});

describe("소속 없이 3단계에 들어온 경우", () => {
  it("저장된 단계가 3이어도 소속이 없으면 소속 확인으로 돌려보낸다", () => {
    window.sessionStorage.setItem(
      "signup-flow",
      JSON.stringify({ schoolStep: 3 }),
    );

    renderSignup();

    expect(screen.getByLabelText("소속코드")).toBeInTheDocument();
    expect(screen.queryByLabelText("이름 *")).toBeNull();
  });
});
