// W5a 학교 고르기. 본사 관리자가 대행할 학교와 사유를 골라 8시간 대행을 시작한다.

import { focusManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));

import ConsoleGate from "@/pages/console/ConsoleGate";
import ProxySelectPage from "@/pages/console/proxy-select/ProxySelectPage";
import { ToastProvider } from "@/pages/console/Toast";
import {
  problem,
  proxyMe,
  renderRoutes,
  stubApi,
} from "@/pages/console/testUtils";

const routes = [
  {
    path: "/teacher",
    Component: ConsoleGate,
    children: [
      { index: true, element: <p>대시보드 화면</p> },
      { path: "proxy", Component: ProxySelectPage },
    ],
  },
];

const TENANTS = {
  tenants: [
    { id: "t1", code: "SM26HB83", name: "한빛고등학교" },
    { id: "t2", code: "SM26HM41", name: "한빛수학학원" },
    { id: "t3", code: "SM26SS72", name: "새솔중학교" },
  ],
};

// 보기 목록(입구 가드, 주소로 받은 기관 확인)과 화면에 보이는 검색 첫 쪽.
const SEARCH = "GET /api/console/proxy/tenants/search";
const page = (items: unknown[], total = items.length) => ({
  body: { items, total },
});
const LISTS = {
  "GET /api/console/proxy/tenants": { body: TENANTS },
  [`${SEARCH}?page=1`]: page(TENANTS.tenants),
};
// 첫 쪽에도 보기 목록에도 없는 기관.
const FAR = { id: "t99", code: "SM26ZZ99", name: "하늘고등학교" };
const FAR_QUERY = `${SEARCH}?page=1&q=${encodeURIComponent("하늘")}`;

const NOT_CONSOLE = problem(403, "NOT_CONSOLE", "no");

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ProxySelectPage", () => {
  it("본사 관리자는 기관 목록과 사유 4개를 보고, 기관와 사유를 모두 고르기 전까지 대행 시작이 막혀 있다", async () => {
    stubApi({
      "GET /api/console/me": NOT_CONSOLE,
      ...LISTS,
    });

    renderRoutes(routes, "/teacher/proxy");

    expect(await screen.findByText("한빛고등학교")).toBeTruthy();
    expect(screen.getByText("SM26HB83")).toBeTruthy();
    for (const reason of [
      "전체 관리자 부재",
      "명단 대행",
      "장애 지원",
      "읽기 전용",
    ]) {
      expect(screen.getByRole("radio", { name: reason })).toBeTruthy();
    }
    const start = screen.getByRole("button", {
      name: "대행 시작",
    }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    expect(screen.queryByText(/8시간 뒤 자동으로 끝나요/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "한빛고등학교" }));
    expect(start.disabled).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: "명단 대행" }));
    expect(start.disabled).toBe(false);
    expect(screen.getByText(/8시간 뒤 자동으로 끝나요/)).toBeTruthy();
  });
  it("기관 목록을 읽지 못하면 다시 시도 안내를 보인다", async () => {
    stubApi({
      "GET /api/console/proxy/tenants": () => {
        throw new TypeError("network");
      },
    });

    renderRoutes(
      [
        {
          path: "/teacher/proxy",
          element: (
            <ToastProvider>
              <ProxySelectPage />
            </ToastProvider>
          ),
        },
      ],
      "/teacher/proxy",
    );

    expect(
      await screen.findByText(
        "기관 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });

  it("대행 권한이 있는 본사 관리자가 다른 콘솔 주소로 들어오면 기관 고르기로 보낸다", async () => {
    stubApi({
      "GET /api/console/me": NOT_CONSOLE,
      ...LISTS,
    });

    const { router } = renderRoutes(routes, "/teacher");

    expect(await screen.findByText("대행할 기관 고르기")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/teacher/proxy");
  });

  it("대행 권한이 없는 계정은 기관 고르기로 가지 않고 이용 권한 없음 안내를 본다", async () => {
    stubApi({
      "GET /api/console/me": NOT_CONSOLE,
      "GET /api/console/proxy/tenants": problem(403, "FORBIDDEN", "no"),
    });

    renderRoutes(routes, "/teacher");

    expect(await screen.findByText("이용 권한이 없어요")).toBeTruthy();
    expect(screen.queryByText("대행할 기관 고르기")).toBeNull();
  });

  it("첫 쪽에 없는 기관을 서버 검색으로 찾아 고르고, 검색을 바꿔도 고른 기관이 남는다", async () => {
    let started = false;
    const calls = stubApi({
      "GET /api/console/me": () => (started ? { body: proxyMe } : NOT_CONSOLE),
      ...LISTS,
      [FAR_QUERY]: page([FAR]),
      [`${SEARCH}?page=1&q=none`]: page([]),
      "POST /api/console/proxy/start": () => {
        started = true;
        return { body: { sessionId: "ps1" } };
      },
    });
    const search = (value: string) =>
      fireEvent.change(screen.getByLabelText("기관 검색"), {
        target: { value },
      });

    renderRoutes(routes, "/teacher/proxy");
    await screen.findByText("한빛고등학교");
    search("하늘");
    fireEvent.click(await screen.findByRole("radio", { name: FAR.name }));
    expect(screen.queryByText("한빛고등학교")).toBeNull();
    search("none");
    expect(
      await screen.findByText(
        "찾는 기관이 없어요. 이름이나 소속코드를 바꿔 보세요",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("radio", { name: FAR.name })).toBeChecked();

    fireEvent.click(screen.getByRole("radio", { name: "명단 대행" }));
    fireEvent.click(screen.getByRole("button", { name: "대행 시작" }));
    await screen.findByText("대시보드 화면");
    expect(
      calls.find((c) => c.key === "POST /api/console/proxy/start")?.body,
    ).toEqual({ tenantId: FAR.id, reason: "roster_proxy" });
  });

  it("50곳을 넘으면 쪽을 넘기고, 주소로 받은 기관은 그 쪽에 없어도 보인다", async () => {
    stubApi({
      "GET /api/console/me": NOT_CONSOLE,
      "GET /api/console/proxy/tenants": { body: TENANTS },
      [`${SEARCH}?page=1`]: page(TENANTS.tenants.slice(0, 1), 51),
      [`${SEARCH}?page=2`]: page([FAR], 51),
    });

    const { router } = renderRoutes(routes, "/teacher/proxy?tenant=t2");
    await screen.findByText("한빛고등학교");
    expect(screen.getByRole("radio", { name: "한빛수학학원" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "2페이지" }));

    expect(await screen.findByText(FAR.name)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "한빛수학학원" })).toBeChecked();
    expect(router.state.location.search).toBe("?tenant=t2&page=2");
  });

  it("대행을 시작하면 고른 기관와 사유를 보내고 me 를 다시 읽은 뒤 대시보드로 간다", async () => {
    let started = false;
    const calls = stubApi({
      "GET /api/console/me": () => (started ? { body: proxyMe } : NOT_CONSOLE),
      ...LISTS,
      "POST /api/console/proxy/start": () => {
        started = true;
        return { body: { sessionId: "ps1" } };
      },
    });

    const { router } = renderRoutes(routes, "/teacher/proxy");
    await screen.findByText("한빛고등학교");
    fireEvent.click(screen.getByRole("radio", { name: "한빛수학학원" }));
    fireEvent.click(screen.getByRole("radio", { name: "장애 지원" }));
    fireEvent.click(screen.getByRole("button", { name: "대행 시작" }));

    expect(await screen.findByText("대시보드 화면")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/teacher");
    expect(
      calls.find((c) => c.key === "POST /api/console/proxy/start")?.body,
    ).toEqual({ tenantId: "t2", reason: "incident_support" });
  });

  it("읽기 전용 사유를 고르면 read_only 로 대행을 시작한다", async () => {
    let started = false;
    const calls = stubApi({
      "GET /api/console/me": () => (started ? { body: proxyMe } : NOT_CONSOLE),
      ...LISTS,
      "POST /api/console/proxy/start": () => {
        started = true;
        return { body: { sessionId: "ps1" } };
      },
    });

    renderRoutes(routes, "/teacher/proxy");
    await screen.findByText("한빛고등학교");
    fireEvent.click(screen.getByRole("radio", { name: "한빛고등학교" }));
    fireEvent.click(screen.getByRole("radio", { name: "읽기 전용" }));
    fireEvent.click(screen.getByRole("button", { name: "대행 시작" }));

    expect(await screen.findByText("대시보드 화면")).toBeTruthy();
    expect(
      calls.find((c) => c.key === "POST /api/console/proxy/start")?.body,
    ).toEqual({ tenantId: "t1", reason: "read_only" });
  });

  it("주소의 tenant, reason 으로 기관과 사유를 미리 고르고, 시작은 사용자가 누를 때만 한다", async () => {
    let started = false;
    const calls = stubApi({
      "GET /api/console/me": () => (started ? { body: proxyMe } : NOT_CONSOLE),
      ...LISTS,
      "POST /api/console/proxy/start": () => {
        started = true;
        return { body: { sessionId: "ps1" } };
      },
    });

    renderRoutes(routes, "/teacher/proxy?tenant=t2&reason=read_only");
    await screen.findByText("한빛고등학교");
    expect(
      (screen.getByRole("radio", { name: "한빛수학학원" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      (screen.getByRole("radio", { name: "읽기 전용" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    const start = screen.getByRole("button", {
      name: "대행 시작",
    }) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
    expect(calls.some((c) => c.key === "POST /api/console/proxy/start")).toBe(
      false,
    );

    fireEvent.click(start);
    expect(await screen.findByText("대시보드 화면")).toBeTruthy();
    expect(
      calls.find((c) => c.key === "POST /api/console/proxy/start")?.body,
    ).toEqual({ tenantId: "t2", reason: "read_only" });
  });

  it("목록에 없는 기관이나 모르는 사유가 주소에 있으면 고르지 않은 상태로 둔다", async () => {
    stubApi({
      "GET /api/console/me": NOT_CONSOLE,
      ...LISTS,
    });

    renderRoutes(routes, "/teacher/proxy?tenant=gone&reason=hack");
    await screen.findByText("한빛고등학교");
    for (const radio of screen.getAllByRole("radio") as HTMLInputElement[]) {
      expect(radio.checked).toBe(false);
    }
    fireEvent.click(screen.getByRole("radio", { name: "명단 대행" }));
    expect(
      (screen.getByRole("button", { name: "대행 시작" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("대행을 시작하지 못하면 오류 알림을 보이고 이 화면에 머문다", async () => {
    stubApi({
      "GET /api/console/me": NOT_CONSOLE,
      ...LISTS,
      "POST /api/console/proxy/start": problem(500, "INTERNAL_ERROR", "x"),
    });

    const { router } = renderRoutes(routes, "/teacher/proxy");
    await screen.findByText("한빛고등학교");
    fireEvent.click(screen.getByRole("radio", { name: "한빛고등학교" }));
    fireEvent.click(screen.getByRole("radio", { name: "전체 관리자 부재" }));
    fireEvent.click(screen.getByRole("button", { name: "대행 시작" }));

    expect(
      await screen.findByText(
        "대행을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe("/teacher/proxy");
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "대행 시작" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
  });

  const LIST_PATH = "/api/console/proxy/tenants";
  const FAILED = "기관 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요";
  const down = () => {
    throw new TypeError("network");
  };

  const standalone = [
    {
      path: "/teacher/proxy",
      element: (
        <ToastProvider>
          <ProxySelectPage />
        </ToastProvider>
      ),
    },
  ];

  it("전체 목록이 끝나지 않아도 검색 결과를 보인다", async () => {
    stubApi({ "GET /api/console/me": NOT_CONSOLE, ...LISTS });
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", (input: Request, init?: RequestInit) =>
      new URL(input.url).pathname === LIST_PATH
        ? new Promise<Response>(() => {})
        : answer(input, init),
    );

    renderRoutes(standalone, "/teacher/proxy");

    expect(await screen.findByText("한빛고등학교")).toBeTruthy();
  });

  it("전체 목록이 실패해도 검색 결과를 보이고 오류를 띄우지 않는다", async () => {
    const calls = stubApi({ ...LISTS, [`GET ${LIST_PATH}`]: down });

    renderRoutes(standalone, "/teacher/proxy");

    expect(await screen.findByText("한빛고등학교")).toBeTruthy();
    await waitFor(() =>
      expect(calls.some((c) => c.key === `GET ${LIST_PATH}`)).toBe(true),
    );
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("검색이 실패해도 고른 기관은 보인다", async () => {
    stubApi({ ...LISTS, [`${SEARCH}?page=1&q=x`]: down });

    renderRoutes(standalone, "/teacher/proxy");
    fireEvent.click(await screen.findByRole("radio", { name: "한빛수학학원" }));
    fireEvent.change(screen.getByLabelText("기관 검색"), {
      target: { value: "x" },
    });

    expect(await screen.findByText(FAILED)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "한빛수학학원" })).toBeChecked();
    expect(screen.queryByText("한빛고등학교")).toBeNull();
  });

  it("창으로 돌아와 다시 읽다 실패하면 받은 목록 위에 오류를 띄우지 않는다", async () => {
    let broken = false;
    const calls = stubApi({
      ...LISTS,
      [`${SEARCH}?page=1`]: () => (broken ? down() : page(TENANTS.tenants)),
    });
    const searches = () =>
      calls.filter((c) => c.key === `${SEARCH}?page=1`).length;

    renderRoutes(standalone, "/teacher/proxy");
    await screen.findByText("한빛고등학교");
    broken = true;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(searches()).toBe(2));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    focusManager.setFocused(undefined);

    expect(screen.queryByText(FAILED)).toBeNull();
    expect(screen.getByText("한빛고등학교")).toBeTruthy();
  });
});
