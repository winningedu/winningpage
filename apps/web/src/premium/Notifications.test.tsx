// 알림함 화면(NOTI-007).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { formatDateTime } from "@winning/core/time/format.js";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ session: { user: { id: "u1" } }, isReady: true }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));

import Notifications from "@/premium/Notifications";

const row = (id: string) => ({
  id,
  notificationId: "N-04",
  content: `${id} 본문`,
  createdAt: "2026-05-06T03:00:00.000Z",
});

function renderAt(path: string) {
  const router = createMemoryRouter(
    [{ path: "/premium/notifications", Component: Notifications }],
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
  return { client, router };
}

beforeEach(() => {
  mocks.get.mockReset();
});

describe("알림함 화면", () => {
  it("알림 이름, 본문, 보는 사람 시간대의 시각, 건수를 보인다", async () => {
    mocks.get.mockResolvedValue({ items: [row("가")], total: 1 });
    renderAt("/premium/notifications");

    expect(await screen.findByText("가 본문")).toBeInTheDocument();
    expect(screen.getByText("학교 안내문 등록")).toBeInTheDocument();
    expect(
      screen.getByText(formatDateTime("2026-05-06T03:00:00.000Z")),
    ).toBeInTheDocument();
    expect(screen.getByText("받은 알림 1건")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "메뉴로" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("받은 알림이 없으면 없다고 알린다", async () => {
    mocks.get.mockResolvedValue({ items: [], total: 0 });
    renderAt("/premium/notifications");

    expect(await screen.findByText("받은 알림이 없어요")).toBeInTheDocument();
  });

  it("읽지 못하면 빈 목록이 아니라 오류를 보인다", async () => {
    mocks.get.mockRejectedValue(new Error("boom"));
    renderAt("/premium/notifications");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "알림을 불러오지 못했어요.",
    );
    expect(screen.queryByText("받은 알림이 없어요")).not.toBeInTheDocument();
  });

  it("다시 읽기가 실패해도 보던 알림을 지우지 않는다", async () => {
    mocks.get.mockResolvedValueOnce({ items: [row("가")], total: 1 });
    mocks.get.mockRejectedValue(new Error("boom"));
    const { client } = renderAt("/premium/notifications");
    await screen.findByText("가 본문");

    await act(() => client.refetchQueries());

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("가 본문")).toBeInTheDocument();
  });

  it("주소의 page 를 서버에 보내고 쪽을 옮긴다", async () => {
    mocks.get.mockResolvedValue({ items: [row("가")], total: 41 });
    const { router } = renderAt("/premium/notifications?page=2");
    await screen.findByText("가 본문");
    expect(mocks.get).toHaveBeenLastCalledWith(
      "premium/notifications?page=2",
      expect.anything(),
    );

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    await waitFor(() => expect(router.state.location.search).toBe("?page=3"));
  });

  it("결과보다 뒤의 쪽이면 첫 쪽으로 옮긴다", async () => {
    mocks.get.mockResolvedValue({ items: [], total: 1 });
    const { router } = renderAt("/premium/notifications?page=9");

    await waitFor(() => expect(router.state.location.search).toBe(""));
  });
});
