// 학적 화면 테스트 공용 도우미. 테스트 파일에서만 import 한다.
// fetch 를 경로별 응답으로 대신하고, 쿼리 클라이언트를 감싸 렌더한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { type ReactElement, type ReactNode, useState } from "react";
import { vi } from "vitest";

interface ApiStub {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

// 같은 경로를 여러 번 부르면 배열의 응답을 차례로 쓰고, 마지막 응답은 되풀이한다.
export type ApiHandler = ApiStub | ApiStub[];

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

/** "METHOD /path" 별 응답. 등록하지 않은 요청은 404. 호출 기록(키, 본문, Authorization)을 돌려준다. */
export function stubApi(routes: Record<string, ApiHandler>) {
  stubBrowserRequest();
  const calls: { key: string; body: unknown; authorization: string | null }[] =
    [];
  const queues = new Map<string, ApiStub[]>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const request = input as Request;
      const url = new URL(request.url, window.location.origin);
      const key = `${request.method} ${url.pathname}${url.search}`;
      const text = await request.text();
      calls.push({
        key,
        body: text ? JSON.parse(text) : undefined,
        authorization: request.headers.get("authorization"),
      });
      const handler = routes[key];
      if (!handler) return new Response("{}", { status: 404 });
      let stub: ApiStub;
      if (Array.isArray(handler)) {
        const queue = queues.get(key) ?? [...handler];
        queues.set(key, queue);
        stub = (queue.length > 1 ? queue.shift() : queue[0]) as ApiStub;
      } else {
        stub = handler;
      }
      return new Response(JSON.stringify(stub.body ?? {}), {
        status: stub.status ?? 200,
        headers: { "Content-Type": "application/json", ...stub.headers },
      });
    }),
  );
  return calls;
}

/** 서버 problem 응답 스텁(RFC 9457). */
export function problem(status: number, code: string, detail = code): ApiStub {
  return {
    status,
    headers: { "Content-Type": "application/problem+json" },
    body: { type: "about:blank", title: "Error", status, detail, code },
  };
}

/** 재시도를 끈 쿼리 클라이언트로 감싸는 wrapper. rerender 에서도 같은 클라이언트가 이어진다. */
export function QueryWrapper({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false },
          mutations: { retry: false },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** 쿼리 클라이언트 안에서 그린다. */
export function renderWithQuery(ui: ReactElement) {
  return render(ui, { wrapper: QueryWrapper });
}
