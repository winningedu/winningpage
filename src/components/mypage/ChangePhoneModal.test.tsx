import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render as renderWithoutClient,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ChangePhoneModal from "@/components/mypage/ChangePhoneModal";

// 번호 변경 요청은 useMutation 이라 QueryClientProvider 안에서 그린다.
function render(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return renderWithoutClient(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

// QA 행240, 휴대폰 번호 변경을 "본인 확인(auth) 다음 새 번호 입력(form)" 두
// 단계로 나눈 전이를 검증한다. sendPhoneCode/verifyPhoneCode 는 auth 단계
// 전이와 무관해 실제 모듈을 그대로 쓰고(supabase.auth 만 모킹), Header.test.tsx
// 의 vi.mock("@/lib/supabase") 관례를 따른다.
const mockGetSession = vi.fn();
const mockSignInWithPassword = vi.fn();

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      signInWithPassword: (...args: unknown[]) =>
        mockSignInWithPassword(...args),
    },
  },
}));

// Node 의 Request 는 상대 URL 을 해석하지 못해서 브라우저처럼 문서 주소 기준으로 풀어 준다.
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

const bodies = new WeakMap<Request, string>();

// 요청 본문은 ky 가 읽고 나면 다시 읽을 수 없어서 호출 시점에 복사해 둔다.
function stubFetch(fetchMock: (request: Request) => Promise<Response>) {
  stubBrowserRequest();
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.set(request, await request.clone().text());
    return fetchMock(request);
  });
}

const bodyOf = (request: Request) => JSON.parse(bodies.get(request) ?? "null");

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const problemResponse = (status: number, code: string, detail: string) =>
  new Response(
    JSON.stringify({ type: "about:blank", title: "x", status, code, detail }),
    { status, headers: { "content-type": "application/problem+json" } },
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderModal() {
  return render(
    <ChangePhoneModal open currentPhone="01012345678" onClose={() => {}} />,
  );
}

async function passAuthStep() {
  fireEvent.change(
    screen.getByPlaceholderText("본인 확인을 위해 비밀번호를 입력해주세요"),
    { target: { value: "correct-password" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "확인" }));
  await waitFor(() =>
    expect(screen.queryByText("본인 확인이 필요해요")).not.toBeInTheDocument(),
  );
}

describe("ChangePhoneModal — 본인 확인 게이트(QA 행240)", () => {
  beforeEach(() => {
    mockGetSession.mockReset();
    mockSignInWithPassword.mockReset();
    mockGetSession.mockResolvedValue({
      data: { session: { user: { email: "student@example.com" } } },
    });
  });

  it("모달을 열면 비밀번호를 먼저 요구하는 auth 단계로 시작한다", () => {
    renderModal();

    expect(screen.getByText("본인 확인이 필요해요")).toBeInTheDocument();
    expect(screen.queryByText("새 휴대폰 번호")).not.toBeInTheDocument();
  });

  it("비밀번호가 틀리면 에러 문구를 보여주고 auth 단계에 머문다", async () => {
    mockSignInWithPassword.mockResolvedValue({
      error: { status: 400, message: "Invalid login credentials" },
    });
    renderModal();

    fireEvent.change(
      screen.getByPlaceholderText("본인 확인을 위해 비밀번호를 입력해주세요"),
      {
        target: { value: "wrong-password" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "확인" }));

    await waitFor(() =>
      expect(
        screen.getByText("비밀번호가 일치하지 않아요."),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText("본인 확인이 필요해요")).toBeInTheDocument();
  });

  it("비밀번호가 맞으면 새 번호 입력(form) 단계로 넘어가고 비밀번호 입력칸은 사라진다", async () => {
    mockSignInWithPassword.mockResolvedValue({ error: null });
    renderModal();

    fireEvent.change(
      screen.getByPlaceholderText("본인 확인을 위해 비밀번호를 입력해주세요"),
      {
        target: { value: "correct-password" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "확인" }));

    await waitFor(() =>
      expect(screen.getByText("휴대폰 번호를 변경해요")).toBeInTheDocument(),
    );
    expect(screen.getByText("새 휴대폰 번호")).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("본인 확인을 위해 비밀번호를 입력해주세요"),
    ).not.toBeInTheDocument();
    expect(mockSignInWithPassword).toHaveBeenCalledWith({
      email: "student@example.com",
      password: "correct-password",
    });
  });
});

// 학부모 핸드폰(target="guardian", 2026-09-03) — 자기 번호(target 기본값)와
// 같은 4단계 흐름을 타되 문구·purpose·change-phone 요청 body가 갈린다.
describe("ChangePhoneModal — 학부모 핸드폰 타겟(target='guardian')", () => {
  beforeEach(() => {
    mockGetSession.mockReset();
    mockSignInWithPassword.mockReset();
    mockGetSession.mockResolvedValue({
      data: { session: { user: { email: "student@example.com" } } },
    });
    mockSignInWithPassword.mockResolvedValue({ error: null });
  });

  it("타이틀·라벨이 학부모 핸드폰으로 바뀐다", async () => {
    render(
      <ChangePhoneModal
        open
        target="guardian"
        currentPhone="01099998888"
        onClose={() => {}}
      />,
    );

    await passAuthStep();

    expect(screen.getByText("학부모 핸드폰을 변경해요")).toBeInTheDocument();
    expect(screen.getByText("현재 학부모 핸드폰")).toBeInTheDocument();
    expect(screen.getByText("새 학부모 핸드폰")).toBeInTheDocument();
    expect(
      screen.queryByText("휴대폰 번호를 변경해요"),
    ).not.toBeInTheDocument();
  });

  it("인증번호 발송 요청이 purpose:'guardian_change'로 전송된다", async () => {
    const fetchMock = vi.fn(async (_request: Request) =>
      jsonResponse({
        expires_in: 180,
        cooldown: 60,
        dry_run: false,
        channel: "alimtalk",
      }),
    );
    stubFetch(fetchMock);

    render(
      <ChangePhoneModal
        open
        target="guardian"
        currentPhone="01099998888"
        onClose={() => {}}
      />,
    );

    await passAuthStep();

    fireEvent.change(screen.getByPlaceholderText("010-0000-0000"), {
      target: { value: "01055556666" },
    });
    fireEvent.click(screen.getByRole("button", { name: "인증번호 보내기" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const call = fetchMock.mock.calls[0];
    if (!call) throw new Error("fetch가 호출되지 않았어요.");
    const [request] = call;
    expect(new URL(request.url).pathname).toBe("/api/send-phone-code");
    expect(bodyOf(request)).toMatchObject({ purpose: "guardian_change" });
  });
});

// 번호 변경 확정(change-phone). 인증번호 발송, 검증을 지나 확인 단계에서 변경할게요를 누른다.
describe("ChangePhoneModal, 번호 변경 확정", () => {
  const onChanged = vi.fn();

  beforeEach(() => {
    onChanged.mockReset();
    mockGetSession.mockReset();
    mockSignInWithPassword.mockReset();
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          user: { email: "student@example.com" },
          access_token: "tok",
        },
      },
    });
    mockSignInWithPassword.mockResolvedValue({ error: null });
  });

  async function goToConfirm(target?: "guardian") {
    render(
      <ChangePhoneModal
        open
        {...(target ? { target } : {})}
        currentPhone="01099998888"
        onClose={() => {}}
        onChanged={onChanged}
      />,
    );
    await passAuthStep();
    fireEvent.change(screen.getByPlaceholderText("010-0000-0000"), {
      target: { value: "010-5555-6666" },
    });
    fireEvent.click(screen.getByRole("button", { name: "인증번호 보내기" }));
    fireEvent.change(
      await screen.findByPlaceholderText(
        "카카오톡으로 보낸 인증번호를 입력해주세요",
      ),
      { target: { value: "123456" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    await screen.findByText("정말 변경하시겠어요?");
  }

  function stubServer(change: () => Response | Promise<Response>) {
    const fetchMock = vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === "/api/send-phone-code") {
        return jsonResponse({
          expires_in: 180,
          cooldown: 60,
          dry_run: false,
          channel: "alimtalk",
        });
      }
      if (path === "/api/verify-phone-code")
        return jsonResponse({ verified: true });
      return change();
    });
    stubFetch(fetchMock);
    return fetchMock;
  }

  function changeRequest(fetchMock: ReturnType<typeof stubServer>) {
    const request = fetchMock.mock.calls
      .map(([call]) => call)
      .find((call) => new URL(call.url).pathname === "/api/change-phone");
    if (!request) throw new Error("change-phone 이 호출되지 않았어요.");
    return request;
  }

  it("변경할게요를 누르면 /api/change-phone 에 번호와 토큰을 보내고 완료 단계로 간다", async () => {
    const fetchMock = stubServer(() =>
      jsonResponse({ phone: "010-5555-6666", target: "self" }),
    );

    await goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "변경할게요" }));

    await waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith("010-5555-6666"),
    );
    const request = changeRequest(fetchMock);
    expect(request.method).toBe("POST");
    expect(request.headers.get("authorization")).toBe("Bearer tok");
    expect(bodyOf(request)).toEqual({ phone: "010-5555-6666" });
  });

  it("학부모 핸드폰이면 target:'guardian' 을 함께 보낸다", async () => {
    const fetchMock = stubServer(() =>
      jsonResponse({ phone: "010-5555-6666", target: "guardian" }),
    );

    await goToConfirm("guardian");
    fireEvent.click(screen.getByRole("button", { name: "변경할게요" }));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(bodyOf(changeRequest(fetchMock))).toEqual({
      phone: "010-5555-6666",
      target: "guardian",
    });
  });

  it("서버가 거절하면 detail 을 보여주고 인증번호 단계로 돌아간다", async () => {
    stubServer(() =>
      problemResponse(409, "phone_taken", "이미 사용 중인 휴대폰 번호입니다."),
    );

    await goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "변경할게요" }));

    expect(
      await screen.findByText("이미 사용 중인 휴대폰 번호입니다."),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("카카오톡으로 보낸 인증번호를 입력해주세요"),
    ).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("요청 중에는 버튼을 막고 변경 중으로 바꾼다", async () => {
    let release: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    stubServer(() => pending);

    await goToConfirm();
    fireEvent.click(screen.getByRole("button", { name: "변경할게요" }));

    const busy = await screen.findByRole("button", { name: "변경 중..." });
    expect(busy).toBeDisabled();
    release(jsonResponse({ phone: "010-5555-6666", target: "self" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("세션이 없으면 요청하지 않고 인증번호 단계로 돌아간다", async () => {
    const fetchMock = stubServer(() => jsonResponse({}));

    await goToConfirm();
    mockGetSession.mockResolvedValue({ data: { session: null } });
    fireEvent.click(screen.getByRole("button", { name: "변경할게요" }));

    expect(
      await screen.findByText(
        "로그인 정보를 확인할 수 없어요. 다시 로그인해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([call]) => new URL(call.url).pathname === "/api/change-phone",
      ),
    ).toBe(false);
  });
});

// 서버가 준 문구에 끊을 곳 없는 긴 값이 와도 상자를 넘지 않는다.
describe("ChangePhoneModal, 서버 문구 줄바꿈", () => {
  const LONG =
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

  beforeEach(() => {
    mockGetSession.mockReset();
    mockSignInWithPassword.mockReset();
    mockGetSession.mockResolvedValue({
      data: { session: { user: { email: "student@example.com" } } },
    });
    mockSignInWithPassword.mockResolvedValue({ error: null });
  });

  it("인증번호 발송 실패 문구가 break-words 다", async () => {
    stubFetch(async () => problemResponse(400, "bad", LONG));
    renderModal();
    await passAuthStep();
    fireEvent.change(screen.getByPlaceholderText("010-0000-0000"), {
      target: { value: "010-5555-6666" },
    });
    fireEvent.click(screen.getByRole("button", { name: "인증번호 보내기" }));

    expect(await screen.findByText(LONG)).toHaveClass("break-words");
  });

  it("인증번호 확인 실패 문구가 break-words 다", async () => {
    stubFetch(async (request) =>
      new URL(request.url).pathname === "/api/send-phone-code"
        ? jsonResponse({
            expires_in: 180,
            cooldown: 60,
            dry_run: false,
            channel: "alimtalk",
          })
        : problemResponse(400, "bad", LONG),
    );
    renderModal();
    await passAuthStep();
    fireEvent.change(screen.getByPlaceholderText("010-0000-0000"), {
      target: { value: "010-5555-6666" },
    });
    fireEvent.click(screen.getByRole("button", { name: "인증번호 보내기" }));
    fireEvent.change(
      await screen.findByPlaceholderText(
        "카카오톡으로 보낸 인증번호를 입력해주세요",
      ),
      { target: { value: "123456" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "다음" }));

    expect(await screen.findByText(LONG)).toHaveClass("break-words");
  });
});
