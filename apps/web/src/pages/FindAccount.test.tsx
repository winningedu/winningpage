// FindAccount.tsx - 스쿨멘토는 이메일(가림)과 소속 이름을 함께 보여주고, 위닝은 지금처럼
// 가린 이메일만 보여준다. 휴대폰 인증은 모킹해 곧바로 통과시킨다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/client";
import FindAccount from "@/pages/FindAccount";

const state = vi.hoisted(() => ({ siteKey: "schoolmentor" }));
const mockPost = vi.fn();

vi.mock("@/config/site", () => ({
  site: {
    get key() {
      return state.siteKey;
    },
    get findAccountTitle() {
      return state.siteKey === "schoolmentor"
        ? "이메일을 찾아드려요"
        : "아이디(이메일)를 찾아드려요";
    },
    features: {
      get tenantScopedPhone() {
        return state.siteKey === "schoolmentor";
      },
    },
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    post: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mockPost(...args)),
    }),
  },
}));

vi.mock("@/hooks/useSignupEnabled", () => ({ useSignupEnabled: () => false }));

vi.mock("@/lib/phoneVerification", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/phoneVerification")>()),
  sendPhoneCode: async () => ({
    ok: true,
    expiresIn: 180,
    cooldown: 60,
    dryRun: false,
  }),
  verifyPhoneCode: async () => ({ ok: true }),
}));

async function verifyPhone() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FindAccount />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("전화번호"), {
    target: { value: "01012345678" },
  });
  fireEvent.click(screen.getByRole("button", { name: "인증번호 보내기" }));
  const code = await screen.findByLabelText("인증번호");
  await waitFor(() => expect(code).toBeEnabled());
  fireEvent.change(code, { target: { value: "123456" } });
}

beforeEach(() => {
  mockPost.mockReset();
  mockPost.mockResolvedValue({
    found: true,
    via: "phone",
    masked_email: "ki****@ex***.com",
    masked_emails: ["ki****@ex***.com", "ab****@ex***.com"],
    accounts: [
      { maskedEmail: "ki****@ex***.com", tenantName: "한빛중학교" },
      { maskedEmail: "ab****@ex***.com", tenantName: null },
      { maskedId: "tea***********", tenantName: "새봄학원" },
    ],
  });
});

describe("FindAccount", () => {
  it("스쿨멘토는 가린 이메일과 소속 이름을 계정마다 보여준다", async () => {
    state.siteKey = "schoolmentor";
    await verifyPhone();

    expect(await screen.findByText("ki****@ex***.com")).toBeInTheDocument();
    expect(screen.getByText("한빛중학교")).toBeInTheDocument();
    expect(screen.getByText("ab****@ex***.com")).toBeInTheDocument();
    expect(screen.getByText("이메일을 찾아드려요")).toBeInTheDocument();
    expect(
      screen.getByText("해당 번호로 가입된 이메일이에요."),
    ).toBeInTheDocument();
  });

  it("스쿨멘토 선생님 계정은 가린 아이디로 보여준다", async () => {
    state.siteKey = "schoolmentor";
    await verifyPhone();

    expect(
      await screen.findByText("아이디 tea***********"),
    ).toBeInTheDocument();
    expect(screen.getByText("새봄학원")).toBeInTheDocument();
  });

  it("위닝은 회원만 있으면 가린 이메일만 보여준다", async () => {
    state.siteKey = "winning";
    mockPost.mockResolvedValue({
      found: true,
      via: "phone",
      masked_email: "ki****@ex***.com",
      masked_emails: ["ki****@ex***.com", "ab****@ex***.com"],
      accounts: [
        { maskedEmail: "ki****@ex***.com", tenantName: "한빛중학교" },
        { maskedEmail: "ab****@ex***.com", tenantName: null },
      ],
    });
    await verifyPhone();

    expect(await screen.findByText("ki****@ex***.com")).toBeInTheDocument();
    expect(screen.queryByText("한빛중학교")).not.toBeInTheDocument();
    expect(screen.getByText("아이디(이메일)를 찾아드려요")).toBeInTheDocument();
  });

  it("위닝 선생님은 가린 아이디를 보고 내부 이메일은 보지 못한다", async () => {
    state.siteKey = "winning";
    mockPost.mockResolvedValue({
      found: true,
      via: "phone",
      masked_email: "te****@teacher.schoolmentor.kr",
      masked_emails: ["te****@teacher.schoolmentor.kr"],
      accounts: [{ maskedId: "tea***********", tenantName: null }],
    });
    await verifyPhone();

    expect(
      await screen.findByText("아이디 tea***********"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/teacher\.schoolmentor\.kr/)).toBeNull();
    expect(screen.getByText("아이디(이메일)를 찾아드려요")).toBeInTheDocument();
  });
});

describe("FindAccount 조회 결과와 실패", () => {
  it("번호를 normalize 해 find-account-by-phone 으로 보낸다", async () => {
    state.siteKey = "schoolmentor";
    await verifyPhone();
    await screen.findByText("ki****@ex***.com");

    expect(mockPost).toHaveBeenCalledWith("find-account-by-phone", {
      json: { phone: "01012345678" },
    });
  });

  it("등록된 계정이 없으면 안내를 보여 준다", async () => {
    mockPost.mockResolvedValue({
      found: false,
      detail: "해당 번호로 등록된 계정이 없습니다.",
    });
    await verifyPhone();

    expect(
      await screen.findByText(/해당 번호로 등록된 계정이 없어요/),
    ).toBeInTheDocument();
  });

  it("서버가 답한 실패는 서버 문구를 보여 준다", async () => {
    mockPost.mockRejectedValue(
      new ApiError({
        status: 401,
        code: "phone_not_verified",
        detail: "휴대폰 인증을 먼저 완료해 주세요.",
      }),
    );
    await verifyPhone();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "휴대폰 인증을 먼저 완료해 주세요.",
    );
  });

  it("응답이 없던 실패는 연결 안내를 보여 준다", async () => {
    mockPost.mockRejectedValue(
      new ApiError({
        status: null,
        code: "NETWORK",
        detail: "네트워크에 연결하지 못했어요.",
      }),
    );
    await verifyPhone();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "연결 상태를 확인한 뒤 다시 시도해 주세요.",
    );
  });
});
