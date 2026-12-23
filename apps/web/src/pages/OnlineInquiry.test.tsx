import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { trackEvent } from "@/lib/analytics";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const mocks = vi.hoisted(() => ({
  setting: null as unknown,
  siteKey: "winning" as "winning" | "schoolmentor",
  get: vi.fn(),
}));

vi.mock("@/config/site", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/site")>();
  return {
    ...actual,
    site: Object.create(actual.site, {
      key: { get: () => mocks.siteKey },
      features: {
        get: () => ({
          ...actual.site.features,
          kakaoChatPreview: mocks.siteKey === "winning",
        }),
      },
      brandName: {
        get: () => (mocks.siteKey === "winning" ? "위닝에듀" : "스쿨멘토"),
      },
    }),
  };
});
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: null, isReady: true }),
}));

import { ToastProvider } from "@/context/ToastContext";
import OnlineInquiry from "@/pages/OnlineInquiry";

const BOARD_LINE =
  "게시판에 남긴 문의는 답변이 등록되면 알림톡으로 알려 드려요.";

beforeEach(() => {
  mocks.siteKey = "winning";
  mocks.get.mockReset();
  mocks.get.mockImplementation((path: string) => ({
    json: async () =>
      path === "admission/app-setting"
        ? { value: mocks.setting }
        : { items: [], total: 0, page: 1, pageSize: 10 },
  }));
});

function renderPage() {
  render(
    <QueryTestProvider>
      <ToastProvider>
        <MemoryRouter>
          <OnlineInquiry />
        </MemoryRouter>
      </ToastProvider>
    </QueryTestProvider>,
  );
}

describe("OnlineInquiry", () => {
  it("카카오톡 문의하기를 누르면 kakao_inquiry_click을 online_inquiry로 보낸다", () => {
    renderPage();

    fireEvent.click(screen.getByRole("link", { name: /카카오톡 문의하기/ }));

    expect(trackEvent).toHaveBeenCalledWith("kakao_inquiry_click", {
      location: "online_inquiry",
    });
  });

  it("위닝에듀에서는 위닝에듀 문구와 채팅 화면 예시 이미지를 보여 준다", () => {
    renderPage();

    expect(
      screen.getByText(
        "버튼을 누르면 위닝에듀 카카오톡 채널 채팅창이 새 창으로 열립니다.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByAltText("위닝에듀 카카오톡 채널 상담 화면 예시"),
    ).toBeInTheDocument();
  });

  it("스쿨멘토에서는 위닝에듀 이름과 채팅 화면 예시 이미지를 보여 주지 않는다", () => {
    mocks.siteKey = "schoolmentor";
    renderPage();

    expect(
      screen.getByText(
        "버튼을 누르면 스쿨멘토 카카오톡 채널 채팅창이 새 창으로 열립니다.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    expect(document.body.textContent).not.toContain("위닝에듀");
  });

  it("출시 스위치가 true 면 알림톡 안내 한 줄과 아래 게시판을 그린다", async () => {
    mocks.setting = true;
    renderPage();

    expect(await screen.findByText(BOARD_LINE)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "온라인문의 게시판" }),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("admission/app-setting", {
      searchParams: { key: "qna_board_enabled" },
      signal: expect.any(AbortSignal),
    });
  });

  it.each([false, null, "yes"])(
    "출시 스위치가 %s 면 안내 한 줄과 게시판을 그리지 않는다",
    async (value) => {
      mocks.setting = value;
      renderPage();

      await vi.waitFor(() =>
        expect(mocks.get).toHaveBeenCalledWith(
          "admission/app-setting",
          expect.anything(),
        ),
      );
      expect(screen.queryByText(BOARD_LINE)).toBeNull();
      expect(
        screen.queryByRole("heading", { name: "온라인문의 게시판" }),
      ).toBeNull();
      expect(mocks.get).not.toHaveBeenCalledWith(
        "qna/posts",
        expect.anything(),
      );
    },
  );
});
