// /teacher 아래 모든 화면의 입구. 로그인, 콘솔 권한, 임시 비밀번호 상태에 따라 보낸다.

import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));

import { site } from "@/config/site";
import ConsoleGate from "@/pages/console/ConsoleGate";
import {
  homeroomMe,
  problem,
  renderRoutes,
  stubApi,
} from "@/pages/console/testUtils";

const routes = [
  {
    path: "/teacher",
    Component: ConsoleGate,
    children: [
      { path: "first-password", element: <p>첫 비밀번호 화면</p> },
      { path: "my", element: <p>마이페이지 화면</p> },
    ],
  },
  { path: "/", element: <p>첫 화면</p> },
  { path: "/login", element: <p>로그인 화면</p> },
];

const basePremium = site.features.premiumSite;

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});
afterEach(() => {
  site.features.premiumSite = basePremium;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ConsoleGate", () => {
  it("로그인하지 않았으면 /login 으로 보낸다", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    // 세션이 없으면 Authorization 없이 보내고 서버가 401 로 답한다.
    stubApi({
      "GET /api/console/me": problem(
        401,
        "UNAUTHENTICATED",
        "로그인이 필요합니다.",
      ),
    });

    const { router } = renderRoutes(routes, "/teacher/my");

    expect(await screen.findByText("로그인 화면")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toBe(
      `?redirect=${encodeURIComponent("/teacher/my")}`,
    );
  });

  it("콘솔 권한이 없는 계정은 접근 불가 안내를 본다", async () => {
    stubApi({
      "GET /api/console/me": problem(403, "NOT_CONSOLE", "no"),
    });

    renderRoutes(routes, "/teacher/my");

    expect(await screen.findByText("이용 권한이 없어요")).toBeTruthy();
    expect(screen.queryByText("마이페이지 화면")).toBeNull();
  });

  it("대행 학교 목록 조회가 실패해도 다시 시도하라는 안내를 보여 준다", async () => {
    stubApi({
      "GET /api/console/me": problem(403, "NOT_CONSOLE", "no"),
      "GET /api/console/proxy/tenants": () => {
        throw new TypeError("network");
      },
    });

    renderRoutes(routes, "/teacher/my");

    expect(
      await screen.findByRole("heading", {
        name: "정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      }),
    ).toBeTruthy();
  });

  it("임시 비밀번호 상태면 어느 콘솔 화면이든 첫 비밀번호 화면으로 보낸다", async () => {
    stubApi({
      "GET /api/console/me": {
        body: { ...homeroomMe, mustChangePassword: true },
      },
    });

    const { router } = renderRoutes(routes, "/teacher/my");

    expect(await screen.findByText("첫 비밀번호 화면")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/teacher/first-password");
  });

  it("임시 비밀번호 상태가 아니면 첫 비밀번호 화면을 직접 열어도 /teacher 로 보낸다", async () => {
    stubApi({ "GET /api/console/me": { body: homeroomMe } });

    const { router } = renderRoutes(routes, "/teacher/first-password");

    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/teacher"),
    );
  });

  it("프리미엄은 첫 비밀번호 화면에서 첫 화면으로 보낸다", async () => {
    site.features.premiumSite = true;
    stubApi({ "GET /api/console/me": { body: homeroomMe } });

    const { router } = renderRoutes(routes, "/teacher/first-password");

    expect(await screen.findByText("첫 화면")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });

  it("정상 계정은 요청한 화면을 본다", async () => {
    stubApi({ "GET /api/console/me": { body: homeroomMe } });

    renderRoutes(routes, "/teacher/my");

    expect(await screen.findByText("마이페이지 화면")).toBeTruthy();
  });

  it("me 조회가 실패하면 다시 시도 버튼을 보여 준다", async () => {
    stubApi({ "GET /api/console/me": { status: 500 } });

    renderRoutes(routes, "/teacher/my");

    expect(
      await screen.findByRole("button", { name: "다시 시도" }),
    ).toBeTruthy();
  });

  it("me 조회가 실패하면 다시 시도하라는 안내도 보여 준다", async () => {
    stubApi({ "GET /api/console/me": { status: 500 } });

    renderRoutes(routes, "/teacher/my");

    expect(
      await screen.findByRole("heading", {
        name: "정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      }),
    ).toBeTruthy();
  });
});
