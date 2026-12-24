// 콘솔 화면 테스트 공용 도우미. 테스트 파일에서만 import 한다.
// fetch 를 경로별 응답으로 대신하고, 라우터와 쿼리 클라이언트를 감싸 렌더한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ConsoleMe } from "@winning/shared/console/me.js";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";
import { ConsoleMeContext } from "@/pages/console/useConsoleMe";

interface ApiStub {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export type ApiHandler = ApiStub | ((init: RequestInit) => ApiStub);

export const homeroomMe: ConsoleMe = {
  kind: "homeroom",
  tenant: {
    id: "t1",
    code: "SM26HB83",
    name: "한빛고등학교",
    orgType: "학교",
    isPremium: false,
  },
  teacher: {
    id: "teacher-1",
    loginId: "SM26HB83K7MPQ2",
    name: "박지훈",
    role: "homeroom",
  },
  classIds: ["c3", "c5"],
  classes: [
    { id: "c5", grade: "고2", name: "5", group: null, isPrimary: false },
    { id: "c3", grade: "고2", name: "3", group: null, isPrimary: true },
  ],
  proxySession: null,
  mustChangePassword: false,
};

export const adminMe: ConsoleMe = {
  ...homeroomMe,
  kind: "school_admin",
  teacher: {
    id: "teacher-2",
    loginId: "SM26HB83R4TXW9",
    name: "최민정",
    role: "school_admin",
  },
  classIds: [],
  classes: [],
};

export const proxyMe: ConsoleMe = {
  ...homeroomMe,
  kind: "hq_proxy",
  teacher: null,
  classIds: [],
  classes: [],
  proxySession: {
    id: "ps1",
    tenantName: "한빛고등학교",
    expiresAt: "2099-01-01T00:00:00Z",
    readOnly: false,
  },
};

// Node 의 Request 는 상대 URL 을 해석하지 못한다(브라우저는 location 기준으로 해석). apps/web/src/lib/http/client.test.ts 와 같은 방법이다.
function stubBrowserRequest() {
  const NodeRequest = globalThis.Request;
  if ("browserStub" in NodeRequest) return;
  vi.stubGlobal(
    "Request",
    class extends NodeRequest {
      static browserStub = true;
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string" ? new URL(input, location.href) : input,
          init,
        );
      }
    },
  );
}

/**
 * "METHOD /path" 별 응답. 등록하지 않은 요청은 404. 호출 기록을 돌려준다.
 * apiFetch 의 (주소, init) 호출과 ky(apps/web/src/lib/http/client.ts)의 Request 호출을 모두 받는다. 키의 경로는 origin 을 뺀 경로와 쿼리다.
 * 바디는 JSON 이고 Content-Type 은 기본 application/json 이다(ky 가 오류 바디를 JSON 으로 읽는다).
 */
export function stubApi(routes: Record<string, ApiHandler>) {
  stubBrowserRequest();
  const calls: { key: string; body: unknown }[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const method = request?.method ?? init?.method ?? "GET";
      const url = new URL(
        request?.url ?? String(input),
        window.location.origin,
      );
      const path = `${url.pathname}${url.search}`;
      const key = `${method} ${path}`;
      const text = request ? await request.text() : init?.body;
      const body = text ? JSON.parse(String(text)) : undefined;
      calls.push({ key, body });
      const handler = routes[key];
      if (!handler) return new Response("{}", { status: 404 });
      const stub =
        typeof handler === "function"
          ? handler({ method, ...(text ? { body: String(text) } : {}) })
          : handler;
      return new Response(JSON.stringify(stub.body ?? {}), {
        status: stub.status ?? 200,
        headers: { "Content-Type": "application/json", ...stub.headers },
      });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

/** 서버 problem 응답 스텁(RFC 9457). 콘솔 라우트의 오류 바디 모양이다. */
export function problem(
  status: number,
  code: string,
  detail = code,
  extra: Record<string, unknown> = {},
): ApiStub {
  return {
    status,
    headers: { "Content-Type": "application/problem+json" },
    body: {
      ...extra,
      type: "about:blank",
      title: "Error",
      status,
      detail,
      code,
    },
  };
}

export function renderRoutes(
  routes: Parameters<typeof createMemoryRouter>[0],
  initialPath: string,
  me: ConsoleMe = homeroomMe,
) {
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ConsoleMeContext.Provider value={{ me, reload: async () => {} }}>
        <RouterProvider router={router} />
      </ConsoleMeContext.Provider>
    </QueryClientProvider>,
  );
  return { router, ...view };
}
