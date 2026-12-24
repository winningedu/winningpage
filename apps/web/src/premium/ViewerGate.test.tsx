// 프리미엄 화면의 본문 가르기. 로그인하지 않은 사람은 로그인으로 보낸다(COM-003).

import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ isReady: true }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ session: null, isReady: auth.isReady }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({ data: undefined, isError: false }),
}));

import ViewerGate from "@/premium/ViewerGate";

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        path: "/premium/my",
        element: <ViewerGate own={() => null} child={() => null} />,
      },
      { path: "/login", element: <p>로그인 화면</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  auth.isReady = true;
});

describe("로그인하지 않은 방문자", () => {
  it("세션을 확인하는 동안에는 기다린다", () => {
    auth.isReady = false;
    const router = renderAt("/premium/my?studentId=x");

    expect(screen.getByText("불러오는 중이에요")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/premium/my");
  });

  it("세션이 없으면 돌아올 주소를 담아 로그인으로 간다", async () => {
    const router = renderAt("/premium/my?studentId=x#top");

    expect(await screen.findByText("로그인 화면")).toBeTruthy();
    expect(
      new URLSearchParams(router.state.location.search).get("redirect"),
    ).toBe("/premium/my?studentId=x#top");
    expect(router.state.historyAction).toBe("REPLACE");
  });
});
