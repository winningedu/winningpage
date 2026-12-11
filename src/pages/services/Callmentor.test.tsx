import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: mocks.get },
}));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import Callmentor from "@/pages/services/Callmentor";

const row = {
  id: "m1",
  mentor_name: "김형준",
  badge: "위닝 8기",
  title_lines: ["서울대 경영"],
  photo_url: "/mentor.png",
  photo_layout: { top: 0, left: 0, width: 100, height: 200 },
  card_width: null,
  sort_order: 1,
};

function renderPage() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <Callmentor />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Callmentor 멘토 카드", () => {
  test("동의 칸 없이 활성 멘토를 읽어 카드를 그린다", async () => {
    mocks.get.mockReturnValue({ json: async () => ({ items: [row] }) });
    renderPage();
    expect(await screen.findByAltText("김형준 멘토")).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("site/home-mentors", {
      searchParams: {},
      signal: expect.any(AbortSignal),
    });
  });

  test("조회가 실패하면 멘토 섹션 없이 나머지를 그린다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new Error("boom");
      },
    });
    renderPage();
    expect(
      await screen.findByText(/30분 화상통화 한 번으로/),
    ).toBeInTheDocument();
    expect(screen.queryByAltText("김형준 멘토")).toBeNull();
  });
});
