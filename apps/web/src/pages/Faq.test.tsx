import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { ApiError } from "@/lib/http/client";
import Faq from "@/pages/Faq";

const respond = (value: unknown) =>
  mocks.get.mockReturnValue({ json: async () => value });

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function renderPage() {
  render(
    <QueryTestProvider>
      <MemoryRouter>
        <Faq />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

describe("Faq", () => {
  test("/api/site/faqs 로 읽은 질문을 그린다", async () => {
    respond({
      items: [
        {
          id: "1",
          question: "환불은 어떻게 하나요",
          answer: "마이페이지에서 신청합니다",
          category: "",
          content_json: null,
          created_at: null,
          is_active: true,
          sort_order: 1,
          updated_at: null,
        },
      ],
    });
    renderPage();
    expect(await screen.findByText("환불은 어떻게 하나요")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("site/faqs", {
      signal: expect.any(AbortSignal),
    });
  });

  test("조회가 실패하면 오류를 기록하고 질문 없이 안내를 보인다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 500, code: "x", detail: "boom" });
      },
    });
    renderPage();
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(screen.queryByText("불러오는 중입니다.")).toBeNull();
  });
});
