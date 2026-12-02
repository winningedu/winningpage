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

import KakaoLink from "./KakaoLink";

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
