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
import DynamicPage from "@/pages/DynamicPage";

const page = {
  body: "본문입니다",
  button_link: null,
  button_text: null,
  created_at: null,
  id: "p1",
  image_url: null,
  image_urls: null,
  is_active: true,
  menu_group: "회사",
  menu_group_order: 1,
  menu_label: "소개",
  slug: "about",
  sort_order: 1,
  subtitle: null,
  title: "회사 소개",
  updated_at: null,
};

beforeEach(() => {
  mocks.get.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function renderPage(slug: string) {
  render(
    <QueryTestProvider>
      <MemoryRouter>
        <DynamicPage slug={slug} />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

describe("DynamicPage", () => {
  test("슬러그로 페이지 한 건을 읽어 제목을 그린다", async () => {
    mocks.get.mockReturnValue({ json: async () => page });
    renderPage("about");
    expect(
      await screen.findByRole("heading", { name: "회사 소개" }),
    ).toBeInTheDocument();
    expect(mocks.get).toHaveBeenCalledWith("site/page-content", {
      searchParams: { slug: "about" },
      signal: expect.any(AbortSignal),
    });
  });

  test("서버가 404 로 답하면 찾을 수 없다는 안내를 보인다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 404,
          code: "NOT_FOUND",
          detail: "페이지를 찾을 수 없습니다.",
        });
      },
    });
    renderPage("none");
    expect(
      await screen.findByRole("heading", {
        name: "페이지를 찾을 수 없습니다.",
      }),
    ).toBeInTheDocument();
  });

  test("서버 오류도 찾을 수 없다는 안내로 보이고 오류를 기록한다", async () => {
    mocks.get.mockReturnValue({
      json: async () => {
        throw new ApiError({ status: 500, code: "x", detail: "boom" });
      },
    });
    renderPage("about");
    expect(
      await screen.findByRole("heading", {
        name: "페이지를 찾을 수 없습니다.",
      }),
    ).toBeInTheDocument();
    expect(console.error).toHaveBeenCalled();
  });
});
