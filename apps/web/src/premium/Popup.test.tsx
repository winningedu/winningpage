// 프리미엄 팝업(NOTI-001, NOTI-005). 로그인한 사람의 오른쪽 아래에만 뜬다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  signedIn: true,
  status: "member",
  popups: [] as object[],
}));
const get = vi.hoisted(() => vi.fn());

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: state.signedIn ? { user: { id: "u1" } } : null,
    isReady: true,
  }),
}));
vi.mock("@/premium/Header", () => ({ default: () => null }));
vi.mock("@/premium/Footer", () => ({ default: () => null }));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (path: string, options?: unknown) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) => {
        get(path, options);
        return schema.parse(
          path === "site/popups"
            ? { items: state.popups }
            : {
                status: state.status,
                startDate: null,
                canRequestConsult: false,
              },
        );
      },
    }),
  },
}));

import { gatePremiumRoutes } from "@/premium/routes";

const popup = (id: string, rest: object = {}) => ({
  id,
  title: `공지 ${id}`,
  url: null,
  image_url: `/${id}.png`,
  mobile_image_url: null,
  open_new_window: false,
  start_date: null,
  end_date: null,
  sort_order: 1,
  is_active: true,
  ...rest,
});

function renderAt(path = "/") {
  const router = createMemoryRouter(
    gatePremiumRoutes([{ children: [{ path: "*", element: <p>화면</p> }] }]),
    { initialEntries: [path] },
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const popupCalls = () => get.mock.calls.filter(([p]) => p === "site/popups");

beforeEach(() => {
  state.signedIn = true;
  state.status = "member";
  state.popups = [popup("a", { url: "/notice/1" })];
  get.mockClear();
  localStorage.clear();
  sessionStorage.clear();
});

describe("프리미엄 팝업", () => {
  it.each([
    ["학생과 학부모", "member", "/"],
    ["컨설턴트", "console", "/teacher"],
  ])(
    "%s 화면에 프리미엄 대상으로 읽어 띄우고, 링크를 연다",
    async (_, status, path) => {
      state.status = status;
      renderAt(path);
      const image = await screen.findByRole("img", { name: "공지 a" });
      expect(image.closest("a")).toHaveAttribute("href", "/notice/1");
      expect(popupCalls()[0]?.[1]).toMatchObject({
        searchParams: { site: "premium" },
      });
    },
  );

  it("링크가 없으면 이미지만 보인다", async () => {
    state.popups = [popup("a")];
    renderAt();
    const image = await screen.findByRole("img", { name: "공지 a" });
    expect(image.closest("a")).toBeNull();
  });
});
