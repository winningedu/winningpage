// 엔진 섹션 목록 상태(쪽, 검색어, 필터)가 주소에 실려 새로고침과 뒤로가기에서 되살아나는지 확인한다.

import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const engine = vi.hoisted(() => ({
  fetchSectionList: vi.fn(),
  fetchSectionRow: vi.fn(),
  deleteSectionRow: vi.fn(),
  fetchExportChunk: vi.fn(),
  removeUploads: vi.fn(),
}));

vi.mock("@/pages/admin/shared/csvExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/shared/csvExport")>()),
  downloadCsvText: vi.fn(),
}));

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  ...engine,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

vi.mock("@/pages/admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

import { api } from "@/lib/http/client";
import { AdminSectionRoute } from "@/pages/Admin";
import { admissionConfigs } from "@/pages/admin/configs/admission";
import { renderSectionRoutes } from "@/pages/admin/engine/testRouter";
import { ConfirmAdminHost } from "@/pages/admin/shared/confirmAdmin";

const RESULT = { id: 1, university_name: "가나대" };
const EMPTY = "등록된 데이터가 없습니다.";

// 잠깐 그려졌다 사라지는 렌더까지 보려고 DOM 에 더해진 노드를 모두 살핀다.
function watchEmptyNotice() {
  const records: MutationRecord[] = [];
  const observer = new MutationObserver((batch) => records.push(...batch));
  observer.observe(document.body, { childList: true, subtree: true });
  return () =>
    [...records, ...observer.takeRecords()].some((record) =>
      [...record.addedNodes].some((node) => node.textContent?.includes(EMPTY)),
    );
}

function searchOf(router: { state: { location: { search: string } } }) {
  return new URLSearchParams(router.state.location.search);
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  engine.fetchSectionList.mockResolvedValue({ items: [RESULT], total: 50 });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("서버 페이지 목록의 필터", () => {
  // 필터와 미검토를 쓰는 서버 페이지 섹션이 아직 없어 입결 config 에 잠시 더한다.
  const config = admissionConfigs.admissionResults as NonNullable<
    (typeof admissionConfigs)[string]
  >;
  const original = { ...config };
  beforeEach(() => {
    Object.assign(config, {
      knowledgeReview: true,
      excel: true,
      listFilter: {
        key: "main_track",
        allLabel: "전체 계열",
        options: [{ value: "인문", label: "인문" }],
      },
    });
  });
  afterEach(() => {
    delete config.listFilter;
    delete config.knowledgeReview;
    Object.assign(config, original);
  });
  const lastParams = () => engine.fetchSectionList.mock.lastCall?.[1];

  it("내보내기에 목록과 같은 검색어, 필터, 미검토 조건을 싣는다", async () => {
    engine.fetchExportChunk.mockResolvedValue({
      items: [RESULT],
      next: null,
    });
    renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?q=가나&filter=인문&stale=1&months=3",
    );
    await screen.findByText("가나대");

    fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));

    await waitFor(() =>
      expect(engine.fetchExportChunk.mock.calls).toEqual([
        [
          "admissionResults",
          0,
          { q: "가나", filter: "인문", stale: "1", months: 3 },
        ],
      ]),
    );
  });

  it("이전 쪽을 임시로 보이는 동안에는 내보내기를 막는다", async () => {
    renderSectionRoutes("admissionResults", "/admin/admissionResults");
    await screen.findByText("가나대");
    const button = () => screen.getByRole("button", { name: "엑셀 다운로드" });
    expect(button()).toBeEnabled();
    engine.fetchSectionList.mockImplementation(() => new Promise(() => {}));

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));

    await waitFor(() => expect(button()).toBeDisabled());
  });

  it("필터와 미검토 조건을 요청에 싣고 page 를 지운다", async () => {
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?page=3",
    );
    await screen.findByText("가나대");
    expect(lastParams()).toEqual({ page: 3, q: "" });

    fireEvent.change(screen.getByRole("combobox", { name: "전체 계열" }), {
      target: { value: "인문" },
    });
    await waitFor(() =>
      expect(lastParams()).toEqual({ page: 1, q: "", filter: "인문" }),
    );
    expect(searchOf(router).has("page")).toBe(false);

    fireEvent.click(screen.getByRole("checkbox", { name: "미검토만 보기" }));
    await waitFor(() =>
      expect(lastParams()).toEqual({
        page: 1,
        q: "",
        filter: "인문",
        stale: "1",
        months: 6,
      }),
    );
  });

  it("주소의 필터와 미검토 개월 수로 처음부터 조회한다", async () => {
    renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?filter=%EC%9D%B8%EB%AC%B8&stale=1&months=3",
    );
    await screen.findByText("가나대");

    expect(engine.fetchSectionList).toHaveBeenCalledTimes(1);
    expect(lastParams()).toEqual({
      page: 1,
      q: "",
      filter: "인문",
      stale: "1",
      months: 3,
    });
  });
});

describe("서버 페이지 목록의 주소 상태", () => {
  it("새로고침한 ?page=2&q=x 는 그 쪽과 검색어로 조회하고 입력창을 채운다", async () => {
    renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?page=2&q=x",
    );

    await screen.findByText("가나대");
    expect(engine.fetchSectionList).toHaveBeenCalledWith(
      "admissionResults",
      { page: 2, q: "x" },
      expect.any(AbortSignal),
    );
    expect(screen.getByRole("textbox")).toHaveValue("x");
  });

  it("검색어를 입력하고 300ms 뒤 주소 q 를 바꾸며 쪽은 1로 돌린다(기본값은 주소에서 뺀다)", async () => {
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?page=3",
    );
    await screen.findByText("가나대");

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "서울" },
    });
    expect(searchOf(router).get("q")).toBeNull();

    await waitFor(() => expect(searchOf(router).get("q")).toBe("서울"));
    expect(searchOf(router).has("page")).toBe(false);
    await waitFor(() =>
      expect(engine.fetchSectionList).toHaveBeenLastCalledWith(
        "admissionResults",
        { page: 1, q: "서울" },
        expect.any(AbortSignal),
      ),
    );
  });

  it("없는 쪽이면 1쪽으로 옮기고 주소에도 반영한다", async () => {
    engine.fetchSectionList.mockImplementation(
      async (_key, { page }: { page: number }) => ({
        items: page === 1 ? [RESULT] : [],
        total: 45,
      }),
    );
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?page=9",
    );
    const emptyShown = watchEmptyNotice();

    await screen.findByText("가나대");
    expect(searchOf(router).has("page")).toBe(false);
    expect(emptyShown()).toBe(false);
  });

  it("전체가 0건이면 빈 안내를 보인다", async () => {
    engine.fetchSectionList.mockResolvedValue({ items: [], total: 0 });
    renderSectionRoutes("admissionResults", "/admin/admissionResults?page=9");

    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });

  it("없는 쪽의 빈 결과를 1쪽을 기다리는 동안 보이지 않는다", async () => {
    engine.fetchSectionList.mockImplementation(
      async (_key, { page }: { page: number }) => {
        if (page === 1) await new Promise(() => {});
        return { items: [], total: 45 };
      },
    );
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?page=9",
    );
    // 1쪽을 요청했으면 그 렌더가 화면에 반영된 뒤다.
    await waitFor(() =>
      expect(engine.fetchSectionList).toHaveBeenLastCalledWith(
        "admissionResults",
        { page: 1, q: "" },
        expect.any(AbortSignal),
      ),
    );

    expect(searchOf(router).has("page")).toBe(false);
    expect(screen.queryByText("등록된 데이터가 없습니다.")).toBeNull();
    expect(
      screen.getByRole("status", { name: /불러오는 중/ }),
    ).toBeInTheDocument();
  });

  it("마지막 쪽의 마지막 행을 지우면 1쪽을 보인다", async () => {
    let total = 21;
    engine.fetchSectionList.mockImplementation(
      async (_key, { page }: { page: number }) => {
        if (page === 1) return { items: [RESULT], total };
        const last = { id: 21, university_name: "끝대" };
        return { items: total === 21 ? [last] : [], total };
      },
    );
    engine.fetchSectionRow.mockResolvedValue({ id: 21 });
    engine.deleteSectionRow.mockImplementation(async () => {
      total = 20;
    });
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?page=2",
      { extras: <ConfirmAdminHost /> },
    );
    await screen.findByText("끝대");
    const emptyShown = watchEmptyNotice();

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "삭제",
      }),
    );

    await screen.findByText("가나대");
    expect(searchOf(router).has("page")).toBe(false);
    expect(emptyShown()).toBe(false);
  });

  it("쪽을 넘기는 동안 이전 쪽을 흐리게 두고, 다음을 다시 눌러도 쪽을 건너뛰지 않는다", async () => {
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    engine.fetchSectionList.mockImplementation(
      async (_key, { page }: { page: number }) => {
        if (page === 1) return { items: [RESULT], total: 100 };
        await hold;
        return { items: [{ id: 2, university_name: "다라대" }], total: 100 };
      },
    );
    const { router, container } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults",
    );
    await screen.findByText("가나대");

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    await waitFor(() =>
      expect(container.querySelector("[aria-busy='true']")).not.toBeNull(),
    );
    expect(screen.getByText("가나대")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: /불러오는 중/ })).toBeNull();
    // 흐리게 남은 행의 번호는 그 행을 받은 쪽의 것이다.
    expect(
      screen.getByRole("row", { name: /가나대/ }).firstChild,
    ).toHaveTextContent("100");

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    expect(searchOf(router).get("page")).toBe("2");

    release();
    await screen.findByText("다라대");
    expect(container.querySelector("[aria-busy='true']")).toBeNull();
  });

  it("섹션을 바꾸면 앞 섹션의 행이 보이지 않는다", async () => {
    engine.fetchSectionList.mockImplementation(async (key: string) => {
      if (key === "goalUniversityCuts") await new Promise(() => {});
      return { items: [RESULT], total: 50 };
    });
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults",
      {
        extraRoutes: [
          {
            path: "/admin/goalUniversityCuts",
            element: <AdminSectionRoute section="goalUniversityCuts" />,
          },
        ],
      },
    );
    await screen.findByText("가나대");

    await act(() => router.navigate("/admin/goalUniversityCuts"));

    expect(
      await screen.findByRole("status", { name: /불러오는 중/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText("가나대")).toBeNull();
  });

  it("긴 검색어는 주소에 앞 25자만 쓰고 입력창은 친 그대로 둔다", async () => {
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults",
    );
    await screen.findByText("가나대");

    const typed = "가".repeat(30);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: typed },
    });

    await waitFor(() =>
      expect(searchOf(router).get("q")).toBe("가".repeat(25)),
    );
    expect(screen.getByRole("textbox")).toHaveValue(typed);
  });

  it("앞 검색어의 응답이 늦게 와도 마지막 검색어의 결과만 남는다", async () => {
    let releaseFirst = () => {};
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    engine.fetchSectionList.mockImplementation(
      async (_key, { q }: { q: string }) => {
        if (q === "가") await first;
        const name =
          q === "가" ? "늦은대" : q === "가나" ? "마지막대" : "처음대";
        return { items: [{ id: 1, university_name: name }], total: 1 };
      },
    );
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults",
    );
    await screen.findByText("처음대");

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "가" } });
    await waitFor(() => expect(searchOf(router).get("q")).toBe("가"));
    fireEvent.change(input, { target: { value: "가나" } });
    await screen.findByText("마지막대");

    await act(async () => releaseFirst());
    expect(screen.getByText("마지막대")).toBeInTheDocument();
    expect(screen.queryByText("늦은대")).toBeNull();
  });

  it("수정 화면에서 취소하면 쪽과 검색어가 그대로인 목록으로 돌아온다", async () => {
    engine.fetchSectionRow.mockResolvedValue(RESULT);
    const { router } = renderSectionRoutes(
      "admissionResults",
      "/admin/admissionResults?page=3&q=abc",
    );
    await screen.findByText("가나대");

    fireEvent.click(screen.getByRole("button", { name: "수정" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/admissionResults/1"),
    );
    fireEvent.click(await screen.findByRole("button", { name: "취소" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/admissionResults"),
    );
    expect(router.state.location.search).toBe("?page=3&q=abc");
    await waitFor(() =>
      expect(engine.fetchSectionList).toHaveBeenLastCalledWith(
        "admissionResults",
        { page: 3, q: "abc" },
        expect.any(AbortSignal),
      ),
    );
  });
});

describe("게시판 섹션의 서버 페이지", () => {
  it("쪽을 실어 조회하고, 목록 열에 없는 배너 파일도 삭제 때 지운다", async () => {
    engine.fetchSectionList.mockResolvedValue({
      items: [{ id: "g1", title: "칼럼" }],
      total: 21,
    });
    engine.fetchSectionRow.mockResolvedValue({
      id: "g1",
      banner_image_url:
        "https://x.test/storage/v1/object/public/banners/admin/b.png",
    });
    renderSectionRoutes("galleries", "/admin/galleries?page=2", {
      extras: <ConfirmAdminHost />,
    });
    await screen.findByText("칼럼");
    expect(engine.fetchSectionList).toHaveBeenLastCalledWith(
      "galleries",
      { page: 2, q: "" },
      expect.any(AbortSignal),
    );

    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "삭제",
      }),
    );

    await waitFor(() =>
      expect(engine.removeUploads).toHaveBeenCalledWith("galleries", [
        "admin/b.png",
      ]),
    );
  });
});

describe("입시 섹션의 서버 페이지", () => {
  it.each([
    "specialHighschool",
    "admissionCaseLogos",
    "admissionUniversities",
    "trendingDepartments",
    "admissionSusiJungsi",
    "admissionGuidelines",
    "winningSuhaengTopicDb",
    "winningSuhaengResourceDb",
    "winningBaseData",
    "winningDbInputs",
  ])("%s 는 쪽을 실어 조회한다", async (section) => {
    engine.fetchSectionList.mockResolvedValue({
      items: [{ id: "a1" }],
      total: 21,
    });
    renderSectionRoutes(section, `/admin/${section}?page=2`);

    // 지식 DB 는 엑셀 패널의 전체 건수를 따로 조회해 마지막 호출이 목록이 아닐 수 있다.
    await waitFor(() =>
      expect(engine.fetchSectionList).toHaveBeenCalledWith(
        section,
        { page: 2, q: "" },
        expect.any(AbortSignal),
      ),
    );
  });
});

describe("합격률 섹션의 요약", () => {
  it.each([
    ["specialHighschoolRates", "special-highschool"],
    ["acceptanceRates", "susi-jungsi"],
  ])("%s 요약은 목록의 쪽과 따로 조회한다", async (section, scope) => {
    engine.fetchSectionList.mockResolvedValue({
      items: [{ id: "a1", year: 2001, rate: 10, is_active: true }],
      total: 21,
    });
    const get = vi.spyOn(api, "get").mockReturnValue({
      json: async () => ({
        items: [
          { id: "1", year: 2025, rate: 90 },
          { id: "2", year: 2026, rate: 80 },
        ],
      }),
    } as never);

    renderSectionRoutes(section, `/admin/${section}?page=2`);

    await screen.findByText("2개년 평균 85.0%");
    expect(get).toHaveBeenCalledWith(
      "board/acceptance-rates",
      expect.objectContaining({ searchParams: { scope } }),
    );
    expect(engine.fetchSectionList).toHaveBeenLastCalledWith(
      section,
      { page: 2, q: "" },
      expect.any(AbortSignal),
    );
  });
});

describe("전량 목록의 주소 상태", () => {
  const REQUESTS = {
    items: [
      { id: 1, status: "requested", student_name: "가" },
      { id: 2, status: "approved", student_name: "나" },
    ],
    total: 2,
  };

  it("목록 필터는 주소 filter 로 되살아나고, 선택지에 없는 값은 무시한다", async () => {
    engine.fetchSectionList.mockResolvedValue(REQUESTS);
    renderSectionRoutes(
      "refundRequests",
      "/admin/refundRequests?filter=approved",
    );

    await screen.findByText("나");
    expect(screen.queryByText("가")).not.toBeInTheDocument();
  });

  it("없는 filter 값은 무시해 전체를 보인다", async () => {
    engine.fetchSectionList.mockResolvedValue(REQUESTS);
    renderSectionRoutes(
      "refundRequests",
      "/admin/refundRequests?filter=없는값",
    );

    expect(await screen.findByText("가")).toBeInTheDocument();
    expect(screen.getByText("나")).toBeInTheDocument();
  });

  it("필터를 고르면 주소 filter 가 바뀌고 쪽은 1이다", async () => {
    engine.fetchSectionList.mockResolvedValue(REQUESTS);
    const { router } = renderSectionRoutes(
      "refundRequests",
      "/admin/refundRequests",
    );
    await screen.findByText("가");

    fireEvent.change(screen.getByLabelText("전체 상태"), {
      target: { value: "requested" },
    });

    expect(searchOf(router).get("filter")).toBe("requested");
  });
});

describe("미검토 필터의 주소 상태", () => {
  it("?stale=1&months=12 는 체크와 개월 수를 되살리고, 끄면 주소에서 지운다", async () => {
    engine.fetchSectionList.mockResolvedValue({ items: [], total: 0 });
    const { router } = renderSectionRoutes(
      "winningSuhaengTopicDb",
      "/admin/winningSuhaengTopicDb?stale=1&months=12",
    );

    const check = await screen.findByRole("checkbox", {
      name: "미검토만 보기",
    });
    expect(check).toBeChecked();
    expect(screen.getByLabelText("미검토 기준 개월 수")).toHaveValue("12");

    fireEvent.click(check);
    expect(searchOf(router).has("stale")).toBe(false);
  });
});

describe("서버 페이지가 아닌 목록의 검색어", () => {
  it("25자를 넘겨도 자르지 않고 주소에 쓴다(입력과 검색 버튼)", async () => {
    const { router } = renderSectionRoutes(
      "refundRequests",
      "/admin/refundRequests",
    );
    const input = await screen.findByRole("textbox");

    fireEvent.change(input, { target: { value: "가".repeat(30) } });
    await waitFor(() =>
      expect(searchOf(router).get("q")).toBe("가".repeat(30)),
    );

    fireEvent.change(input, { target: { value: "나".repeat(40) } });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    expect(searchOf(router).get("q")).toBe("나".repeat(40));
  });
});
