// 유튜브 주소를 가진 공지 팝업은 팝업 층을 접고 영상 창에서 재생하며, 영상을 닫으면 같은 팝업이 다시 보인다.
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const state = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  held: {} as Record<string, Promise<void>>,
  failing: [] as string[],
}));

vi.mock("@/lib/version/runningVersion", () => ({ versionChecker: null }));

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
      bannerEmptyNotice: false,
    },
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/site/siteApi.testkit")).siteApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    state,
  ),
);

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
  },
}));

vi.mock("@/lib/board/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/board/hooks")>()),
  useColumnCategories: () => [],
}));

vi.mock("@/hooks/useHomeMentors", () => ({
  useHomeMentors: () => ({ mentors: [] }),
}));

const { default: Home } = await import("@/pages/Home");

function popupRow(id: string, title: string, url: string | null) {
  return {
    id,
    title,
    url,
    image_url: `/${id}.png`,
    mobile_image_url: null,
    open_new_window: true,
    start_date: null,
    end_date: null,
    sort_order: 1,
    is_active: true,
  };
}

const video = popupRow(
  "p1",
  "설명회 영상",
  "https://www.youtube.com/watch?v=abcDEF12345",
);
const notice = popupRow("p2", "안내", "https://example.com/notice");

async function renderHome(popups: unknown[]) {
  state.rows = { popups };
  render(
    <QueryTestProvider>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryTestProvider>,
  );
  return screen.findByLabelText("공지 팝업");
}

async function playVideo() {
  fireEvent.click(
    screen.getByRole("button", { name: "설명회 영상 영상 재생" }),
  );
  return screen.findByRole("dialog", { name: "설명회 영상" });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("Home 공지 팝업 유튜브 재생", () => {
  test("유튜브 팝업을 누르면 팝업 층이 사라지고 영상 창이 열린다", async () => {
    const layer = await renderHome([video]);
    expect(within(layer).queryByRole("link")).toBeNull();

    await playVideo();

    expect(document.querySelector("iframe")?.getAttribute("src")).toContain(
      "abcDEF12345",
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("공지 팝업")).toBeNull(),
    );
  });

  const closers: [string, () => void][] = [
    [
      "X 버튼",
      () => fireEvent.click(screen.getByRole("button", { name: "닫기" })),
    ],
    [
      "Esc",
      () =>
        fireEvent.keyDown(document.activeElement ?? document.body, {
          key: "Escape",
        }),
    ],
  ];

  test.each(closers)(
    "영상을 %s로 닫으면 팝업 두 장이 모두 다시 보인다",
    async (_, close) => {
      await renderHome([video, notice]);
      await playVideo();
      await waitFor(() =>
        expect(screen.queryByLabelText("공지 팝업")).toBeNull(),
      );

      close();

      const layer = await screen.findByLabelText("공지 팝업");
      expect(
        within(layer).getByRole("img", { name: "설명회 영상" }),
      ).toBeInTheDocument();
      expect(
        within(layer).getByRole("img", { name: "안내" }),
      ).toBeInTheDocument();
      expect(document.querySelector("iframe")).toBeNull();
    },
  );

  test("유튜브가 아닌 팝업은 href와 target이 있는 링크 그대로다", async () => {
    const layer = await renderHome([notice]);

    const link = within(layer).getByRole("link", { name: "안내" });
    expect(link).toHaveAttribute("href", "https://example.com/notice");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  });

  test("주소가 없는 팝업은 이미지를 감싸는 링크도 버튼도 없다", async () => {
    const layer = await renderHome([popupRow("p3", "그림", null)]);

    const image = within(layer).getByRole("img", { name: "그림" });
    expect(image.closest("a, button")).toBeNull();
  });

  const layerClosers: [string, () => void][] = [
    [
      "오늘 하루 보지않기",
      () =>
        fireEvent.click(
          screen.getByRole("button", { name: /오늘 하루 보지않기/ }),
        ),
    ],
    [
      "닫기",
      () => fireEvent.click(screen.getByRole("button", { name: "닫기" })),
    ],
    [
      "Esc",
      () =>
        fireEvent.keyDown(document.activeElement ?? document.body, {
          key: "Escape",
        }),
    ],
  ];

  test.each(layerClosers)(
    "재생 중이 아니면 %s로 팝업 층이 닫힌다",
    async (_, close) => {
      await renderHome([video]);

      close();

      await waitFor(() =>
        expect(screen.queryByLabelText("공지 팝업")).toBeNull(),
      );
    },
  );
});
