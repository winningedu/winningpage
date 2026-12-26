// 프리미엄 팝업(NOTI-001, NOTI-005). 로그인한 사람의 오른쪽 아래에만 뜬다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

import { ENTRY_A } from "@/lib/premium-entry/entry.testkit";
import { saveEntry } from "@/lib/premium-entry/state";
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

  it.each([
    ["ended", "이용 기간이 끝난 계정이에요"],
    ["not_started", "아직 이용 기간 전이에요"],
    ["not_member", "프리미엄 회원 전용"],
  ])(
    "안내 화면만 보이는 경우(%s)에는 팝업을 부르지도 띄우지도 않는다",
    async (status, title) => {
      state.status = status;
      renderAt();
      await screen.findByRole("heading", { name: title });
      expect(popupCalls()).toEqual([]);
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    },
  );

  it("인쇄할 때는 팝업을 숨긴다", async () => {
    renderAt();
    await screen.findByRole("img", { name: "공지 a" });
    expect(screen.getByRole("complementary")).toHaveClass("print:hidden");
  });

  it("링크가 없으면 이미지만 보인다", async () => {
    state.popups = [popup("a")];
    renderAt();
    const image = await screen.findByRole("img", { name: "공지 a" });
    expect(image.closest("a")).toBeNull();
  });

  it("오늘 하루 보지 않기를 누르면 그 팝업은 다시 열어도 뜨지 않는다", async () => {
    state.popups = [popup("a"), popup("b")];
    renderAt();
    await screen.findByRole("img", { name: "공지 a" });
    fireEvent.click(
      screen.getByRole("button", { name: "오늘 하루 보지 않기" }),
    );
    expect(screen.getByRole("img", { name: "공지 b" })).toBeInTheDocument();
    cleanup();
    renderAt();
    await screen.findByRole("img", { name: "공지 b" });
    expect(
      screen.queryByRole("img", { name: "공지 a" }),
    ).not.toBeInTheDocument();
  });

  it("닫기는 저장하지 않고 다음 것을 보인다. 상위 3개 밖은 올라오지 않는다", async () => {
    state.popups = ["a", "b", "c", "d"].map((id) => popup(id));
    renderAt();
    await screen.findByRole("img", { name: "공지 a" });
    for (const next of ["b", "c"]) {
      fireEvent.click(screen.getByRole("button", { name: "닫기" }));
      expect(
        screen.getByRole("img", { name: `공지 ${next}` }),
      ).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(localStorage.getItem("hiddenPopupIds")).toBeNull();
  });

  it("로그아웃해 로그인 화면에 오면 팝업이 없고 요청도 없다(COM-017)", async () => {
    state.signedIn = false;
    renderAt("/login");
    await screen.findByText("화면");
    expect(popupCalls()).toEqual([]);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("컨설턴트가 학생 계정에 들어간 화면에서는 팝업을 부르지 않는다", async () => {
    saveEntry(ENTRY_A);
    state.status = "console";
    renderAt("/teacher");
    await screen.findByText("화면");
    expect(popupCalls()).toEqual([]);
  });
});
