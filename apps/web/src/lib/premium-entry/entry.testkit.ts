// 진입 테스트의 공용 준비: 토큰이 있는 세션, 상대 주소를 받는 Request, 응답을 정하는 fetch.

import { vi } from "vitest";

export const ENTRY_A = {
  sessionId: "7b0c2f3e-7d8a-4c9e-9a3b-1f2e3d4c5b6a",
  studentName: "가학생",
  service: "심화탐구",
  expiresAt: "2026-12-24T18:00:00.000Z",
} as const;

export const ENTRY_B = {
  ...ENTRY_A,
  sessionId: "0f9e8d7c-6b5a-4d3c-8b2a-1a0b9c8d7e6f",
  studentName: "나학생",
} as const;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function stubFetch(
  respond: (request: Request) => Response | Promise<Response> = () => json({}),
) {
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
  const spy = vi.fn(async (request: Request) => respond(request));
  vi.stubGlobal("fetch", spy);
  return spy;
}

export function endedProblem(): Response {
  return json(
    {
      type: "about:blank",
      title: "Forbidden",
      status: 403,
      detail: "학생 계정 진입이 끝났어요.",
      code: "PREMIUM_ENTRY_ENDED",
    },
    403,
  );
}

/** 문서를 떠나는 동작을 지켜본다. */
export function stubLocation() {
  const location = {
    href: "http://localhost/app/inquiry",
    replace: vi.fn(),
    reload: vi.fn(),
  };
  vi.stubGlobal("location", location);
  return location;
}
