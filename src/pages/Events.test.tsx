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
import Events from "@/pages/Events";

const notice = {
  attachments: null,
  category: null,
  content: "본문",
  created_at: "2026-11-01T00:00:00Z",
  file_name: null,
  file_url: null,
  id: "n1",
  image_url: null,
  image_urls: null,
  is_active: true,
  is_pinned: false,
  sort_order: 1,
  title: "공지 제목",
  updated_at: null,
  view_count: 0,
};

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function renderPage(entry: string) {
  render(
    <QueryTestProvider>
      <MemoryRouter initialEntries={[entry]}>
        <Events />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

describe("Events 상세", () => {
  test("?id= 상세는 /api/board/rows 로 읽은 글을 그린다", async () => {
    mocks.get.mockReturnValue({ json: async () => ({ items: [notice] }) });
    renderPage("/events?id=n1");
    expect(
      await screen.findByRole("heading", { name: "공지 제목" }),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("board/rows", {
      searchParams: { source: "notices" },
      signal: expect.any(AbortSignal),
    });
  });

  test("목록에 없는 id 이면 목록 화면으로 돌아간다", async () => {
    mocks.get.mockReturnValue({ json: async () => ({ items: [] }) });
    renderPage("/events?id=none");
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "공지 제목" })).toBeNull();
  });
});
