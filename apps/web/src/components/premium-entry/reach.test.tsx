// 담임 컨설턴트 계정(학생이 아닌 계정)으로 진입했을 때 프리미엄 사이트의 전체 라우터에서 세 서비스 화면에 닿는다.

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { PREMIUM_ENTRY_HEADER } from "@winning/shared/premium/entry.js";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ENTRY_A, json, stubFetch } from "@/lib/premium-entry/entry.testkit";

vi.mock("@/lib/supabase", () => {
  const session = {
    user: { id: "consultant-1", user_metadata: {} },
    access_token: "t",
  };
  // 헤더 메뉴와 킥 판정이 읽는 표는 빈 결과로 답한다.
  const query: unknown = new Proxy(() => {}, {
    get: (_, key) =>
      key === "then"
        ? (done: (value: unknown) => void) => done({ data: null, error: null })
        : query,
    apply: () => query,
  });
  return {
    supabase: {
      from: () => query,
      rpc: () => query,
      channel: () => query,
      removeChannel: () => {},
      auth: {
        getSession: async () => ({ data: { session } }),
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe: () => {} } },
        }),
        signOut: async () => ({ error: null }),
      },
    },
  };
});

let App: typeof import("@/App");
let Auth: typeof import("@/context/AuthProvider");
let queries: typeof import("@/lib/queryClient");

beforeAll(async () => {
  vi.stubEnv("VITE_PREMIUM_SITE", "1");
  vi.resetModules();
  App = await import("@/App");
  Auth = await import("@/context/AuthProvider");
  queries = await import("@/lib/queryClient");
}, 120_000);

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  sessionStorage.clear();
  queries.queryClient.clear();
  window.scrollTo = () => {};
});

function open(path: string, service: string) {
  const entry = { ...ENTRY_A, service };
  if (service) sessionStorage.setItem("premium-entry", JSON.stringify(entry));
  const fetchSpy = stubFetch((request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/premium/access")
      return json({
        status: "console",
        startDate: null,
        canRequestConsult: false,
      });
    if (pathname === "/api/console/entry") return json({ entry });
    if (pathname === "/api/check-service-access")
      return json({
        allowed: true,
        quotaRemaining: null,
        quotaTotal: null,
        planEndsAt: null,
        planLabel: null,
      });
    return json({}, 404);
  });
  const router = createMemoryRouter(App.routes, { initialEntries: [path] });
  const view = render(
    <QueryClientProvider client={queries.queryClient}>
      <Auth.AuthProvider>
        <RouterProvider router={router} />
      </Auth.AuthProvider>
    </QueryClientProvider>,
  );
  return { router, fetchSpy, view };
}

const SERVICES = [
  ["/app/performance", "수행평가", "수행평가 사이드바"],
  ["/app/inquiry", "심화탐구", "심화탐구 사이드바"],
  ["/app/selfeval", "자기평가", "자기평가서 사이드바"],
] as const;

describe("담임 컨설턴트의 학생 계정 진입", () => {
  it.each(SERVICES)(
    "%s 화면까지 닿고 이용권은 학생의 것으로 묻는다",
    async (path, service, sidebar) => {
      const { router, fetchSpy } = open(path, service);

      expect(
        await screen.findByRole(
          "complementary",
          { name: sidebar },
          { timeout: 20_000 },
        ),
      ).toBeTruthy();
      expect(router.state.location.pathname).toBe(path);
      expect(
        screen.getByRole("region", { name: "학생 계정 진입" }).textContent,
      ).toContain(`${ENTRY_A.studentName} 학생 계정으로 진행 중`);
      const check = fetchSpy.mock.calls.find(([request]) =>
        request.url.endsWith("/api/check-service-access"),
      );
      expect(check?.[0].headers.get(PREMIUM_ENTRY_HEADER)).toBe(
        ENTRY_A.sessionId,
      );
    },
    30_000,
  );

  it("들어간 서비스가 아닌 화면은 콘솔로 보낸다", async () => {
    const { router } = open("/app/inquiry", "수행평가");

    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/teacher/),
    );
  });

  it("진입이 없으면 콘솔 계정은 서비스 화면을 열지 못한다", async () => {
    const { router } = open("/app/inquiry", "");

    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/teacher/),
    );
  });
});
