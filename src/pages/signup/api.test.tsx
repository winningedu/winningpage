// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProfileRegistered } from "./api";

const getSession = vi.fn();
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: (...args: unknown[]) => getSession(...args) },
  },
}));

// Node 의 Request 는 상대 URL 을 해석하지 못한다. 브라우저처럼 문서 주소를 기준으로 풀어 준다.
function stubBrowserRequest() {
  const NodeRequest = Request;
  vi.stubGlobal(
    "Request",
    class extends NodeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(
          typeof input === "string" ? new URL(input, location.href) : input,
          init,
        );
      }
    },
  );
}

function stubFetch(respond: () => Response | Promise<Response>) {
  const spy = vi.fn(async (_request: Request) => respond());
  vi.stubGlobal("fetch", spy);
  return spy;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    {children}
  </QueryClientProvider>
);

async function check() {
  const { result } = renderHook(() => useProfileRegistered(), { wrapper });
  return result.current();
}

beforeEach(() => {
  getSession.mockResolvedValue({
    data: { session: { user: { id: "u1" }, access_token: "access" } },
  });
  stubBrowserRequest();
});

afterEach(() => {
  vi.unstubAllGlobals();
  getSession.mockReset();
});

describe("useProfileRegistered", () => {
  it("이메일과 member_type 이 모두 있으면 이미 가입한 계정이다", async () => {
    const spy = stubFetch(() =>
      json({ email: "a@b.co", memberType: "student" }),
    );

    expect(await check()).toBe(true);

    const request = spy.mock.calls[0]?.[0];
    expect(new URL(request?.url ?? "").pathname).toBe(
      "/api/signup/profile-status",
    );
    expect(request?.method).toBe("GET");
    expect(request?.headers.get("authorization")).toBe("Bearer access");
  });

  it("둘 중 하나라도 비어 있으면 가입 전이다", async () => {
    stubFetch(() => json({ email: "a@b.co", memberType: null }));
    expect(await check()).toBe(false);

    stubFetch(() => json({ email: null, memberType: null }));
    expect(await check()).toBe(false);
  });

  it("읽기에 실패해도 막지 않고 가입 전으로 본다", async () => {
    stubFetch(() => new Response("", { status: 500 }));
    expect(await check()).toBe(false);
  });
});
