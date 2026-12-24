// 알림함 화면(NOTI-007).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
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

beforeEach(() => mocks.get.mockReset());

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
  });
});
