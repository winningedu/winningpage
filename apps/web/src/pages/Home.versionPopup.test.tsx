// 새 버전 확인이 홈 공지 팝업보다 먼저다. 첫 확인이 끝나기 전과 새 배포가 감지된 동안에는
// 공지 팝업을 요청하지도 열지도 않는다. 감지기가 없거나 확인이 실패해도 팝업은 막히지 않는다.
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const state = vi.hoisted(() => ({
  notice: true,
  rows: {} as Record<string, unknown[]>,
  // 값이 있으면 해당 테이블 조회를 resolve 전까지 붙잡아 둔다(로딩 상태 재현).
  held: {} as Record<string, Promise<void>>,
  failing: [] as string[],
  pendingId: null as string | null,
  firstCheckDone: true,
  noChecker: false,
  requested: [] as string[],
  listeners: new Set<() => void>(),
}));

// 새 배포 감지 상태만 흉내 낸다. 감지기는 구독과 현재 값만 쓰인다.
vi.mock("@/lib/version/runningVersion", () => ({
  get versionChecker() {
    if (state.noChecker) return null;
    return {
      start: () => () => {},
      subscribe: (listener: () => void) => {
        state.listeners.add(listener);
        return () => state.listeners.delete(listener);
      },
      getPendingId: () => state.pendingId,
      getFirstCheckDone: () => state.firstCheckDone,
    };
  },
}));

vi.mock("@/config/site", () => ({
  site: {
    company: {},
    news: {
      maxRows: 5,
      companyTitle: "회사소식",
      noticeTitle: "공지사항",
      companyEmpty: "등록된 회사소식이 없습니다.",
      noticeEmpty: "등록된 공지사항이 없습니다.",
    },
    features: {
      premium: false,
      hiddenPrograms: [],
      get bannerEmptyNotice() {
        return state.notice;
      },
    },
  },
}));

// 어떤 경로를 요청했는지 기록한다.
vi.mock("@/lib/http/client", async (importOriginal) => {
  const mod = (await import("@/lib/site/siteApi.testkit")).siteApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    state,
  );
  const get = mod.api.get;
  mod.api.get = (path, options) => {
    state.requested.push(String(path));
    return get(path, options);
  };
  return mod;
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    // useMatchedTenantIds 가 세션을 먼저 확인한다(비로그인이면 서버를 부르지 않는다).
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

// 칼럼 칩 목록은 이 테스트의 관심사가 아니다(홈 칼럼 박스는 칩 없이 전체로 그린다).
vi.mock("@/lib/board/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/board/hooks")>()),
  useColumnCategories: () => [],
}));

vi.mock("@/hooks/useHomeMentors", () => ({
  useHomeMentors: () => ({ mentors: [] }),
}));

const { default: Home } = await import("@/pages/Home");

function renderHome() {
  render(
    <QueryTestProvider>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

function notify() {
  act(() => {
    for (const listener of state.listeners) listener();
  });
}

const popupRequested = () => state.requested.includes("site/popups");

beforeEach(() => {
  state.rows = {
    popups: [
      {
        id: "p1",
        title: "공지",
        url: null,
        image_url: "/popup.png",
        mobile_image_url: null,
        open_new_window: false,
        start_date: null,
        end_date: null,
        sort_order: 1,
        is_active: true,
      },
    ],
  };
  state.pendingId = null;
  state.firstCheckDone = true;
  state.noChecker = false;
  state.requested = [];
  state.listeners.clear();
});

afterEach(() => {
  cleanup();
});

describe("Home 공지 팝업과 새 버전 확인", () => {
  test("첫 확인이 같은 id 로 끝났으면 공지 팝업을 요청하고 연다", async () => {
    renderHome();
    expect(await screen.findByLabelText("공지 팝업")).toBeInTheDocument();
    expect(popupRequested()).toBe(true);
  });

  test("첫 확인이 끝나기 전에는 공지 팝업을 요청하지 않다가 끝나면 요청한다", async () => {
    state.firstCheckDone = false;
    renderHome();
    await screen.findAllByText("배너가 없어요");
    expect(popupRequested()).toBe(false);
    expect(screen.queryByLabelText("공지 팝업")).toBeNull();

    state.firstCheckDone = true;
    notify();

    expect(await screen.findByLabelText("공지 팝업")).toBeInTheDocument();
    expect(popupRequested()).toBe(true);
  });

  test("첫 확인에서 새 버전이 나오면 공지 팝업을 요청하지 않는다", async () => {
    state.pendingId = "new";
    renderHome();
    await screen.findAllByText("배너가 없어요");
    expect(popupRequested()).toBe(false);
    expect(screen.queryByLabelText("공지 팝업")).toBeNull();
  });

  test("감지기가 없으면 바로 공지 팝업을 연다", async () => {
    state.noChecker = true;
    renderHome();
    expect(await screen.findByLabelText("공지 팝업")).toBeInTheDocument();
    expect(popupRequested()).toBe(true);
  });

  test("공지 팝업이 열린 뒤 새 버전이 감지되면 공지 팝업이 닫힌다", async () => {
    renderHome();
    await screen.findByLabelText("공지 팝업");

    state.pendingId = "new";
    notify();

    await waitFor(() =>
      expect(screen.queryByLabelText("공지 팝업")).toBeNull(),
    );
  });
});
