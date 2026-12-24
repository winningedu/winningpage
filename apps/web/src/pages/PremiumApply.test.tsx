// 위닝에듀 프리미엄 이용 화면의 문구를 고정한다. 이용안내(스쿨멘토) 화면이 같은
// 컴포넌트를 쓰게 되어도 위닝에듀 출력은 바뀌지 않아야 한다.
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trackEvent } from "@/lib/analytics";
import { ApiError } from "@/lib/http/client";

const mockPost = vi.fn();

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

// 상담 신청은 @/lib/http/client 의 api 를 가로챈다(응답은 실제 zod 스키마로 한 번 더 통과시킨다).
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mockPost(...args)),
    }),
  },
}));

vi.mock("@/components/premiumBook/usePremiumBookPages", () => ({
  usePremiumBookPages: () => ({
    pages: [],
    loading: false,
    error: null,
    retry: () => {},
  }),
}));

const { default: PremiumApply } = await import("@/pages/PremiumApply");

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PremiumApply />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const problem = (status: number, code: string, detail: string) =>
  new ApiError({
    status,
    code,
    detail,
    problem: {
      type: "about:blank",
      title: "Bad Request",
      status,
      detail,
      code,
    },
  });

function fillAndSubmit(phone = "010-1234-5678") {
  fireEvent.change(screen.getByPlaceholderText("예 : 홍길동"), {
    target: { value: "홍길동" },
  });
  fireEvent.change(screen.getByPlaceholderText("010-0000-0000"), {
    target: { value: phone },
  });
  fireEvent.change(screen.getByLabelText("이용하고 싶으신 서비스 *"), {
    target: { value: "대입컨설팅 프로그램" },
  });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "상담 신청하기" }));
}

describe("PremiumApply 상담 신청 이벤트", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("접수가 성공하면 consult_apply 이벤트를 보낸다", async () => {
    mockPost.mockResolvedValue({});
    renderPage();

    fillAndSubmit();

    await waitFor(() =>
      expect(trackEvent).toHaveBeenCalledWith("consult_apply"),
    );
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith("create-consult-request", {
      json: {
        name: "홍길동",
        phone: "010-1234-5678",
        email: "",
        service: "대입컨설팅 프로그램",
        message: "",
        agree: true,
      },
    });
  });

  it("휴대폰 번호가 아니면 휴대폰 번호 안내를 보여 주고 보내지 않는다", async () => {
    renderPage();

    fillAndSubmit("2931234567");

    expect(
      await screen.findByText("휴대폰 번호(010으로 시작)를 입력해주세요."),
    ).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("서버가 거절하면 서버 문구를 보여 주고 이벤트를 보내지 않는다", async () => {
    mockPost.mockRejectedValue(problem(400, "invalid_name", "실패"));
    renderPage();

    fillAndSubmit();

    expect(await screen.findByText("실패")).toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it("problem 이 아닌 실패는 기본 문구를 보여 준다", async () => {
    mockPost.mockRejectedValue(
      new ApiError({
        status: 500,
        code: "HTTP_500",
        detail: "요청을 처리하지 못했어요.",
      }),
    );
    renderPage();

    fillAndSubmit();

    expect(
      await screen.findByText(
        "상담 신청 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("네트워크 실패는 네트워크 문구를 보여 준다", async () => {
    mockPost.mockRejectedValue(
      new ApiError({
        status: null,
        code: "NETWORK",
        detail: "네트워크에 연결하지 못했어요.",
      }),
    );
    renderPage();

    fillAndSubmit();

    expect(
      await screen.findByText(
        "네트워크 오류로 상담 신청에 실패했습니다. 잠시 후 다시 시도해주세요.",
      ),
    ).toBeInTheDocument();
  });

  it("요청이 끝나기 전에는 버튼이 막혀 있다", async () => {
    mockPost.mockReturnValue(new Promise(() => {}));
    renderPage();

    fillAndSubmit();

    expect(
      await screen.findByRole("button", { name: "접수 중…" }),
    ).toBeDisabled();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});

describe("PremiumApply (위닝에듀)", () => {
  it("히어로와 상담 신청 머리말이 프리미엄 문구 그대로다", () => {
    renderPage();

    expect(screen.getByText("프리미엄 이용")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "위닝에듀만의 프리미엄 서비스를 확인해보세요",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("문의")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "프리미엄 서비스 상담 신청하기",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "문의사항을 남겨주시면 위닝에듀 팀이 확인 후 연락드립니다.",
      ),
    ).toBeInTheDocument();
  });

  it("책자 뷰어 접근성 이름이 프리미엄 안내 책자 그대로다", () => {
    renderPage();

    expect(
      screen.getByRole("group", { name: "프리미엄 안내 책자" }),
    ).toBeInTheDocument();
  });

  it("이메일 예시와 서비스 선택지가 프리미엄 6종이다", () => {
    renderPage();

    expect(
      screen.getByPlaceholderText("example@winningedu.com"),
    ).toBeInTheDocument();
    const options = screen
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual([
      "이용 서비스 선택",
      "대입컨설팅 프로그램",
      "특목고입학 프로그램",
      "대학원입학 프로그램",
      "해외명문대 진학컨설팅",
      "국제학교 학습관리",
      "국제・해외고 국내대 입학컨설팅",
    ]);
  });
});
