import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { PREMIUM_ACCESS_CODE } from "@winning/shared/premium/access.js";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ signedIn: true }));
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: state.signedIn ? { user: { id: "u1" } } : null,
    isReady: true,
  }),
}));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { signOut: mocks.signOut } },
}));
vi.mock("@/premium/Header", () => ({ default: () => <header>헤더</header> }));
vi.mock("@/premium/Footer", () => ({ default: () => null }));
vi.mock("@/lib/http/client", async (importOriginal) => {
  const reply = (fn: typeof mocks.get, args: unknown[]) => ({
    json: async (schema: { parse: (value: unknown) => unknown }) =>
      schema.parse(await fn(...args)),
  });
  return {
    ...(await importOriginal<typeof import("@/lib/http/client")>()),
    api: {
      get: (...args: unknown[]) => reply(mocks.get, args),
      post: (...args: unknown[]) => reply(mocks.post, args),
    },
  };
});

import { ApiError } from "@/lib/http/client";
import { ENTRY_A } from "@/lib/premium-entry/entry.testkit";
import { adminMe, homeroomMe } from "@/pages/console/testUtils";
import { IDLE_LOGOUT_MS } from "@/pages/console/useIdleLogout";
import AccessGate from "@/premium/AccessGate";
import Notifications from "@/premium/Notifications";

const LINE = "이용권으로 쓰는 서비스는 위닝에듀에서 이용해 주세요";

const verdict = (status: string, rest: object = {}) => ({
  status,
  startDate: null,
  canRequestConsult: false,
  ...rest,
});

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        Component: AccessGate,
        children: [
          { path: "/teacher", element: <p>콘솔 화면</p> },
          { path: "/premium/notifications", Component: Notifications },
          {
            path: "*",
            element: (
              <>
                <p>서비스 화면</p>
                <input aria-label="쓰던 글" />
              </>
            ),
          },
        ],
      },
    ],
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
  return client;
}

afterEach(() => focusManager.setFocused(undefined));

beforeEach(() => {
  state.signedIn = true;
  mocks.get.mockReset();
  mocks.post.mockReset();
});

describe("프리미엄 이용 안내(COM-002, COM-009)", () => {
  it("회원은 화면을 그대로 본다", async () => {
    mocks.get.mockResolvedValue(verdict("member"));
    renderAt("/app/goal");
    expect(await screen.findByText("서비스 화면")).toBeInTheDocument();
  });

  it.each([
    ["not_member", "프리미엄 회원 전용"],
    ["not_started", "2026-01-02부터 이용할 수 있어요"],
    ["ended", "이용 기간이 끝난 계정이에요"],
  ])("%s 는 화면을 막고 안내와 이용권 줄을 보인다", async (status, text) => {
    mocks.get.mockResolvedValue(verdict(status, { startDate: "2026-01-02" }));
    renderAt("/mypage");
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(screen.queryByText("서비스 화면")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("종료 뒤의 학생은 재등록 상담을 요청한다", async () => {
    mocks.get.mockResolvedValue(verdict("ended", { canRequestConsult: true }));
    mocks.post.mockResolvedValue({ requestId: 1 });
    renderAt("/");
    expect(
      await screen.findByText(
        "재등록하면 기존 기록과 리포트를 그대로 이어서 볼 수 있어요",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "재등록 상담 요청" }));
    expect(
      await screen.findByText("재등록 상담 요청을 보냈어요"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith("premium/consult-request", {
      headers: { "Idempotency-Key": expect.any(String) },
    });
  });

  it("COM-009 보내기에 실패한 뒤 다시 누르면 같은 Idempotency-Key 로 보낸다", async () => {
    mocks.get.mockResolvedValue(verdict("ended", { canRequestConsult: true }));
    mocks.post.mockRejectedValueOnce(new Error("network"));
    mocks.post.mockResolvedValue({ requestId: 1 });
    renderAt("/");
    const button = await screen.findByRole("button", {
      name: "재등록 상담 요청",
    });
    fireEvent.click(button);
    await screen.findByRole("alert");
    fireEvent.click(button);
    await screen.findByText("재등록 상담 요청을 보냈어요");
    const keys = mocks.post.mock.calls.map(
      ([, init]) => init.headers["Idempotency-Key"],
    );
    expect(keys[1]).toBe(keys[0]);
  });

  it("COM-009 이미 보낸 요청이 있다는 409 는 보낸 상태로 보인다", async () => {
    mocks.get.mockResolvedValue(verdict("ended", { canRequestConsult: true }));
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: PREMIUM_ACCESS_CODE.CONSULT_ALREADY_SENT,
        detail: "이미 상담 요청을 보냈어요.",
      }),
    );
    renderAt("/");
    fireEvent.click(
      await screen.findByRole("button", { name: "재등록 상담 요청" }),
    );
    expect(
      await screen.findByText("재등록 상담 요청을 보냈어요"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("COM-002 프리미엄 기관의 관리자는 콘솔로 보낸다", async () => {
    consoleUser(adminMe);
    renderAt("/");
    expect(await screen.findByText("콘솔 화면")).toBeInTheDocument();
  });

  it("NOTI-007 컨설턴트는 콘솔로 보내지 않고 알림함을 연다", async () => {
    mocks.get.mockImplementation(async (path: string) =>
      path === "premium/access" ? verdict("console") : { items: [], total: 0 },
    );
    renderAt("/premium/notifications");
    expect(await screen.findByText("받은 알림이 없어요")).toBeInTheDocument();
    expect(paths()).not.toContain("console/me");
  });

  it("NOTI-007 학생 계정에 들어간 컨설턴트는 알림함 요청을 보내지 않는다", async () => {
    sessionStorage.setItem("premium-entry", JSON.stringify(ENTRY_A));
    mocks.get.mockResolvedValue(verdict("console"));
    renderAt("/premium/notifications");
    expect(await screen.findByText("콘솔 화면")).toBeInTheDocument();
    expect(mocks.get.mock.calls.map(([path]) => path)).toEqual([
      "premium/access",
    ]);
    sessionStorage.clear();
  });

  it("판정을 읽지 못하면 화면을 열지 않는다", async () => {
    mocks.get.mockRejectedValue(new Error("down"));
    renderAt("/app/goal");
    expect(
      await screen.findByRole("button", { name: "다시 시도" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("서비스 화면")).not.toBeInTheDocument();
  });

  it("회원 판정 뒤에 다시 읽기가 실패해도 화면과 입력한 값이 남는다", async () => {
    mocks.get.mockResolvedValueOnce(verdict("member"));
    mocks.get.mockRejectedValue(new Error("down"));
    const client = renderAt("/app/goal");
    fireEvent.change(await screen.findByLabelText("쓰던 글"), {
      target: { value: "초안" },
    });
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.waitFor(() =>
      expect(client.getQueryCache().getAll()[0]?.state.status).toBe("error"),
    );
    // 알림은 다음 틱에 나가므로 화면이 그려질 때까지 한 번 양보한다.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.getByLabelText("쓰던 글")).toHaveValue("초안");
    expect(
      screen.queryByRole("button", { name: "다시 시도" }),
    ).not.toBeInTheDocument();
  });

  it.each(["/login", "/login/find-password", "/terms/student/privacy"])(
    "%s 는 판정 없이 연다",
    (path) => {
      renderAt(path);
      expect(screen.getByText("서비스 화면")).toBeInTheDocument();
      expect(mocks.get).not.toHaveBeenCalled();
    },
  );

  it("로그인하지 않으면 판정 없이 기존 화면에 맡긴다", () => {
    state.signedIn = false;
    renderAt("/");
    expect(screen.getByText("서비스 화면")).toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

/** 컨설턴트 판정을 주고 console/me 는 인자로 받은 대로 답한다. */
function consoleUser(me: unknown) {
  mocks.get.mockImplementation(async (path: string) => {
    if (path === "premium/access") return verdict("console");
    if (me instanceof Error) throw me;
    return me;
  });
}

const paths = () => mocks.get.mock.calls.map(([path]) => path);

describe("컨설턴트의 첫 화면", () => {
  it.each(["/", "/info/column", "/info/column/list", "/info/column/7"])(
    "컨설턴트는 %s 를 그대로 본다",
    async (path) => {
      consoleUser(homeroomMe);
      renderAt(path);
      expect(await screen.findByText("서비스 화면")).toBeInTheDocument();
    },
  );

  it.each(["/app/goal", "/premium/my"])(
    "컨설턴트가 %s 를 열면 console/me 없이 콘솔로 보낸다",
    async (path) => {
      consoleUser(homeroomMe);
      renderAt(path);
      expect(await screen.findByText("콘솔 화면")).toBeInTheDocument();
      expect(paths()).toEqual(["premium/access"]);
    },
  );

  it.each([
    ["기관 관리자", adminMe],
    ["임시 비밀번호", { ...homeroomMe, mustChangePassword: true }],
    ["로그인 만료", new ApiError({ status: 401, code: "X", detail: "x" })],
    [
      "콘솔 권한 없음",
      new ApiError({ status: 403, code: "NOT_CONSOLE", detail: "x" }),
    ],
    ["읽기 실패", new Error("down")],
  ])("%s 이면 / 에서 콘솔로 보낸다", async (_name, me) => {
    consoleUser(me);
    renderAt("/");
    expect(await screen.findByText("콘솔 화면")).toBeInTheDocument();
    expect(screen.queryByText("서비스 화면")).not.toBeInTheDocument();
  });

  it("기관 관리자는 게시판 주소에서도 콘솔로 간다", async () => {
    consoleUser(adminMe);
    renderAt("/info/column");
    expect(await screen.findByText("콘솔 화면")).toBeInTheDocument();
  });

  it("console/me 를 읽는 동안에는 불러오는 화면을 보인다", async () => {
    consoleUser(new Promise(() => {}));
    renderAt("/");
    await vi.waitFor(() => expect(paths()).toContain("console/me"));
    expect(screen.getByText("불러오는 중이에요")).toBeInTheDocument();
    expect(screen.queryByText("서비스 화면")).not.toBeInTheDocument();
  });

  it("컨설턴트의 홈에서도 30분 동안 입력이 없으면 로그아웃한다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    consoleUser(homeroomMe);
    renderAt("/");
    await screen.findByText("서비스 화면");
    expect(mocks.signOut).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(IDLE_LOGOUT_MS));
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    vi.useRealTimers();
  });

  it("학생 계정에 들어간 컨설턴트는 / 에서 콘솔로 가고 console/me 를 읽지 않는다", async () => {
    sessionStorage.setItem("premium-entry", JSON.stringify(ENTRY_A));
    consoleUser(homeroomMe);
    renderAt("/");
    expect(await screen.findByText("콘솔 화면")).toBeInTheDocument();
    expect(paths()).toEqual(["premium/access"]);
    sessionStorage.clear();
  });
});

const MENTOR =
  "멘토와 함께 진행하는 서비스입니다. 학교 안내문이 있으면 멘토에게 전달해 주세요. 결과자료는 MY서비스에서 확인할 수 있습니다";

const TOGETHER = "위닝에듀가 함께해요";
const PHOTO = "위닝에듀 단체 사진";

describe("멘토와 함께하는 3종(MTR-001)", () => {
  it.each([
    "/app/performance",
    "/app/performance/s1",
    "/app/selfeval",
    "/app/selfeval/s/s1/result",
    "/app/inquiry",
    "/app/inquiry/topics",
    // 옛 리포트 주소는 MY서비스의 리포트 화면이 대신한다.
    "/app/performance/reports",
    "/app/performance/reports/s1",
    "/app/selfeval/s/s1/report",
    "/app/inquiry/reports",
    "/app/inquiry/reports/s1",
  ])("학생과 학부모에게 %s 는 안내만 보인다", async (path) => {
    mocks.get.mockResolvedValue(verdict("member"));
    renderAt(path);
    expect(await screen.findByText(MENTOR)).toBeInTheDocument();
    expect(screen.queryByText("서비스 화면")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/premium/materials", "/premium/my"]);
  });

  it("안내 문장 위에 함께해요 문구와 단체 사진을 차례로 보인다", async () => {
    mocks.get.mockResolvedValue(verdict("member"));
    renderAt("/app/performance");
    const sentence = await screen.findByText(MENTOR);
    const line = screen.getByText(TOGETHER);
    const photo = screen.getByRole("img", { name: PHOTO });
    expect(line.compareDocumentPosition(photo)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(photo.compareDocumentPosition(sentence)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(photo).toHaveAttribute("width", "1280");
    expect(photo).toHaveAttribute("height", "720");
  });

  it("다른 안내 화면에는 문구와 사진이 없다", async () => {
    mocks.get.mockResolvedValue(verdict("not_member"));
    renderAt("/app/performance");
    expect(await screen.findByText(LINE)).toBeInTheDocument();
    expect(screen.queryByText(TOGETHER)).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: PHOTO })).not.toBeInTheDocument();
  });

  it.each(["/app/goal", "/app/growth", "/premium/my/reports/performance/s1"])(
    "%s 는 그대로 연다",
    async (path) => {
      mocks.get.mockResolvedValue(verdict("member"));
      renderAt(path);
      expect(await screen.findByText("서비스 화면")).toBeInTheDocument();
    },
  );
});
