import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ memberType: "student" }));
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  print: vi.fn(),
  build: vi.fn(),
  stored: vi.fn(),
  target: vi.fn(),
}));

vi.mock("@/lib/selfeval/api", () => ({
  buildReport: mocks.build,
  fetchReport: mocks.stored,
}));

// 인쇄에 넘긴 파일 이름과 그 순간 인쇄 대상의 글을 남긴다.
vi.mock("react-to-print", () => ({
  useReactToPrint:
    (options: {
      documentTitle: string;
      contentRef: { current: HTMLElement | null };
    }) =>
    () => {
      mocks.target(options.contentRef.current);
      mocks.print(
        options.documentTitle,
        options.contentRef.current?.textContent,
      );
    },
}));
vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ error: vi.fn() }),
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({
    session: { user: { id: "u1" } },
    userId: "u1",
    isReady: true,
  }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({
    data: { role: "user", member_type: state.memberType, name: "" },
    isError: false,
  }),
}));
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: (...args: unknown[]) => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse(await mocks.get(...args)),
    }),
  },
}));

import { makeDesign } from "@/components/inquiry/design/designFixture";
import { SAMPLE_PAYLOAD } from "@/components/selfeval/report/testFixtures";
import { ApiError } from "@/lib/http/client";
import Report from "@/premium/Report";

const performance = (patch: object = {}) => ({
  service: "performance",
  title: "수행평가 리포트",
  studentName: "김하나",
  gradeLabel: "고1",
  topicTitle: "광합성 속도 탐구",
  designSavedAt: "2026-03-01T03:00:00Z",
  finalSavedAt: "2026-03-05T03:00:00Z",
  design: {
    sections: [{ id: "a", label: "주제", text: "설계한 광합성 탐구" }],
  },
  final: {
    sections: [{ id: "b", label: "본론", text: "최종 제출한 글" }],
  },
  ...patch,
});

const growth = (patch: object = {}) => ({
  service: "growth",
  title: "성장설계 리포트",
  studentName: "김하나",
  gradeLabel: "고2",
  issuedAt: "2026-03-02T03:00:00Z",
  report: {
    narrative: null,
    overview: [],
    sections: [],
    omitted: null,
    excludedSectionIds: [],
  },
  ...patch,
});

const FINAL = {
  fields: {
    topic: "효소 반응 탐구",
    concept: "효소",
    method: "온도를 바꿔 쟀다",
    result: "속도가 늘었다",
    limitation: "표본이 적다",
    numbers: [],
    sources: [],
  },
  sections: {
    I: "확정한 동기 글",
    II: "",
    III: "",
    IV: "",
    V: "",
    VI: "",
    VII: "",
    VIII: "",
  },
};

let view: unknown;

function renderScreen(url: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/premium/my/reports/:service/:id" element={<Report />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const fail = (status: number, code: string, detail = "서버 문구") =>
  mocks.get.mockImplementation((url: string) => {
    if (url === "premium/children") {
      return { children: [{ id: "child-1", name: "첫째" }] };
    }
    throw new ApiError({ status, code, detail });
  });

beforeEach(() => {
  state.memberType = "student";
  view = performance();
  mocks.print.mockReset();
  mocks.build.mockReset();
  mocks.stored.mockReset();
  mocks.target.mockReset();
  mocks.get
    .mockReset()
    .mockImplementation((url: string) =>
      url === "premium/children"
        ? { children: [{ id: "child-1", name: "첫째" }] }
        : view,
    );
});

describe("프리미엄 리포트 화면", () => {
  it("MY서비스로 돌아가는 링크, 제목, PDF 저장과 결과 리포트만 보인다", async () => {
    renderScreen("/premium/my/reports/performance/p1");

    expect(await screen.findByText("최종 제출한 글")).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 1, name: "수행평가 리포트" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "MY서비스로" })).toHaveAttribute(
      "href",
      "/premium/my",
    );
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "PDF 저장",
    ]);
    expect(screen.queryByText("설계한 광합성 탐구")).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/report?service=performance&id=p1",
      expect.anything(),
    );
  });

  it("설계 리포트 탭을 고르면 설계를 보인다", async () => {
    renderScreen("/premium/my/reports/performance/p1");

    fireEvent.click(await screen.findByRole("tab", { name: "설계 리포트" }));

    expect(
      within(screen.getByRole("tabpanel")).getByText("설계한 광합성 탐구"),
    ).toBeVisible();
    expect(screen.queryByText("최종 제출한 글")).toBeNull();
  });

  it("PDF 저장은 지금 고른 탭의 리포트를 표지와 함께 인쇄한다", async () => {
    renderScreen("/premium/my/reports/performance/p1");
    await screen.findByText("최종 제출한 글");

    fireEvent.click(screen.getByRole("button", { name: "PDF 저장" }));
    fireEvent.click(screen.getByRole("tab", { name: "설계 리포트" }));
    fireEvent.click(screen.getByRole("button", { name: "PDF 저장" }));

    const printed = (at: number) => mocks.print.mock.calls[at] ?? [];
    const [resultName, result] = printed(0);
    const [designName, design] = printed(1);
    expect([resultName, designName]).toEqual([
      "광합성 속도 탐구_김하나_최종제출본",
      "광합성 속도 탐구_김하나_구성설계리포트",
    ]);
    expect(result).toContain("최종 제출본");
    expect(result).not.toContain("평가 리포트");
    expect(result).toContain("김하나");
    expect(result).toContain("최종 제출한 글");
    expect(result).not.toContain("설계한 광합성 탐구");
    expect(design).toContain("통합 설계 리포트");
    expect(design).toContain("설계한 광합성 탐구");
    expect(design).not.toContain("최종 제출한 글");
  });

  it("성장설계의 PDF 파일 이름은 학생 화면과 같은 규칙이다", async () => {
    view = growth({
      report: {
        narrative: { theme: "생명과학 탐구", subthemes: null, stage: "탐색" },
        overview: [],
        sections: [],
        omitted: null,
        excludedSectionIds: [],
      },
    });
    renderScreen("/premium/my/reports/growth/g1");

    fireEvent.click(await screen.findByRole("button", { name: "PDF 저장" }));

    expect(mocks.print).toHaveBeenCalledWith(
      "성장설계_리포트_생명과학 탐구",
      expect.stringContaining("김하나"),
    );
  });

  // 화면의 흰 카드가 인쇄 대상 안에 들면 PDF 모양이 바뀐다.
  it.each([
    ["performance", performance(), true],
    ["growth", growth(), false],
  ])("%s 리포트의 인쇄 대상 밖 흰 카드 여부", async (service, data, carded) => {
    view = data;
    renderScreen(`/premium/my/reports/${service}/r1`);

    fireEvent.click(await screen.findByRole("button", { name: "PDF 저장" }));

    const [printed] = mocks.target.mock.lastCall as [HTMLElement];
    expect(printed.closest(".bg-white") !== null).toBe(carded);
    expect(printed).not.toHaveClass("bg-white");
  });

  // 학생 화면의 표지와 같은 제목, 학생 이름, 학년, 날짜다.
  const coverText = () =>
    screen.getByRole("region", { name: /리포트 표지/ }).textContent;

  it("수행평가 표지는 주제, 학년과 고른 리포트의 저장일을 쓴다", async () => {
    renderScreen("/premium/my/reports/performance/p1");
    await screen.findByText("최종 제출한 글");

    expect(coverText()).toContain("광합성 속도 탐구");
    expect(coverText()).toContain("학생명김하나");
    expect(coverText()).toContain("학년고등학교 1학년");
    expect(coverText()).toContain("저장일2026. 03. 05");
    // 학생의 리포트 창처럼 머리글에도 제목과 주제가 있다.
    expect(
      screen.getByRole("heading", { level: 2, name: "최종 제출본" })
        .nextElementSibling,
    ).toHaveTextContent("광합성 속도 탐구");

    fireEvent.click(screen.getByRole("tab", { name: "설계 리포트" }));
    expect(coverText()).toContain("저장일2026. 03. 01");
  });

  it("성장설계 표지는 학년과 발행일을 쓴다", async () => {
    view = growth();
    renderScreen("/premium/my/reports/growth/g1");
    await screen.findByRole("button", { name: "PDF 저장" });

    expect(coverText()).toContain("성장설계 리포트");
    expect(coverText()).toContain("학년고등학교 2학년");
    expect(coverText()).toContain("발행일2026. 03. 02");
  });

  it("심화탐구의 설계와 결과는 저마다의 표지와 파일 이름을 쓴다", async () => {
    view = {
      service: "inquiry",
      title: "심화탐구 리포트",
      studentName: "김하나",
      gradeLabel: "고2",
      topicTitle: "효소 반응 탐구",
      completedAt: "2026-03-04T03:00:00Z",
      design: makeDesign(),
      final: FINAL,
    };
    renderScreen("/premium/my/reports/inquiry/i1");
    const save = async () =>
      fireEvent.click(await screen.findByRole("button", { name: "PDF 저장" }));
    const cover = () =>
      screen.getByRole("region", { name: "심화탐구 리포트 표지" });

    await save();
    expect(mocks.print).toHaveBeenLastCalledWith(
      "심화탐구_보고서_효소 반응 탐구",
      expect.anything(),
    );
    expect(cover()).toHaveTextContent("IN-DEPTH RESEARCH REPORT");
    expect(cover()).not.toHaveTextContent(/평가 리포트|평가표|핵심 오류/);
    // 표지의 차례는 인쇄되는 칸의 제목과 같다.
    const panel = screen.getByRole("tabpanel");
    expect(
      within(cover())
        .getAllByTestId("cover-area")
        .map((area) => area.textContent?.slice(2)),
    ).toEqual(
      within(panel)
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    );
    expect(within(panel).getByText("온도를 바꿔 쟀다")).toBeVisible();
    expect(within(panel).getByText("확정한 동기 글")).toBeVisible();
    expect(screen.queryByRole("button", { name: "전체 복사" })).toBeNull();
    expect(coverText()).toContain("효소 반응 탐구");
    expect(coverText()).toContain("학년고등학교 2학년");
    expect(coverText()).toContain("확정일2026. 03. 04");

    fireEvent.click(screen.getByRole("tab", { name: "설계 리포트" }));
    await save();
    expect(mocks.print).toHaveBeenLastCalledWith(
      "심화탐구_설계리포트_효소 반응 탐구",
      expect.anything(),
    );
    // 학생의 설계 화면 표지와 같이 날짜 칸이 없다.
    expect(cover()).toHaveTextContent("IN-DEPTH RESEARCH DESIGN REPORT");
    expect(coverText()).toContain("효소 반응 탐구");
    expect(coverText()).toContain("학년고등학교 2학년");
    expect(coverText()).not.toContain("확정일");
  });

  it("한쪽만 있으면 탭 없이 그것만 보인다", async () => {
    view = performance({ final: null });
    renderScreen("/premium/my/reports/performance/p1");

    expect(await screen.findByText("설계한 광합성 탐구")).toBeVisible();
    expect(screen.queryByRole("tablist")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "PDF 저장" }));
    expect(mocks.print).toHaveBeenCalledWith(
      expect.stringContaining("설계"),
      expect.stringContaining("설계한 광합성 탐구"),
    );
  });

  it("학부모는 자녀 id 로 읽고 자녀의 MY서비스로 돌아간다", async () => {
    state.memberType = "parent";
    view = growth();
    renderScreen("/premium/my/reports/growth/g1?studentId=child-1");

    expect(
      await screen.findByRole("heading", { level: 1, name: "성장설계 리포트" }),
    ).toBeVisible();
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "premium/report?service=growth&id=g1&studentId=child-1",
        expect.anything(),
      ),
    );
    expect(screen.getByRole("link", { name: "MY서비스로" })).toHaveAttribute(
      "href",
      "/premium/my?studentId=child-1",
    );
  });

  it("불러오는 동안 알린다", () => {
    mocks.get.mockReturnValue(new Promise(() => {}));
    renderScreen("/premium/my/reports/growth/g1");

    expect(screen.getByText("불러오는 중이에요")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    [404, "NOT_FOUND", "리포트를 찾을 수 없어요"],
    [403, "FORBIDDEN", "학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요"],
    [403, "PREMIUM_ENDED", "서버 문구"],
    [500, "INTERNAL", "리포트를 불러오지 못했어요."],
  ])("%s %s 는 '%s' 를 보인다", async (status, code, message) => {
    fail(status, code);
    renderScreen("/premium/my/reports/growth/g1");

    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("모르는 서비스 주소는 서버를 부르지 않고 찾을 수 없다고 한다", async () => {
    renderScreen("/premium/my/reports/diagnosis/d1");

    expect(await screen.findByText("리포트를 찾을 수 없어요")).toBeVisible();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("학부모에게 아직 만들지 않은 자기평가 리포트는 학생이 열어야 한다고 알린다", async () => {
    state.memberType = "parent";
    fail(404, "PREMIUM_REPORT_NOT_BUILT");
    renderScreen("/premium/my/reports/selfeval/e1?studentId=child-1");

    expect(
      await screen.findByText(
        "아직 리포트가 준비되지 않았어요. 학생이 MY서비스에서 리포트를 한 번 열면 볼 수 있어요",
      ),
    ).toBeVisible();
  });
});

const selfeval = {
  service: "selfeval",
  title: "자기평가 리포트",
  studentName: "김하나",
  subject: "생명과학",
  activityName: null,
  area: "subject",
  report: SAMPLE_PAYLOAD,
};

// 저장본이 생기기 전에는 404, 생긴 뒤에는 문서를 준다.
function notBuiltUntil(built: () => boolean) {
  mocks.get.mockImplementation(() => {
    if (built()) return selfeval;
    throw new ApiError({
      status: 404,
      code: "PREMIUM_REPORT_NOT_BUILT",
      detail: "아직 만들어진 리포트가 없어요.",
    });
  });
}

const document_ = () => screen.queryByRole("region", { name: /리포트 표지/ });

describe("학생이 아직 없는 자기평가 리포트를 열면", () => {
  it("한 번 만들어 보인다", async () => {
    let built = false;
    notBuiltUntil(() => built);
    mocks.build.mockImplementation(async () => {
      built = true;
      return { kind: "ok", data: {} };
    });
    renderScreen("/premium/my/reports/selfeval/e1");

    expect(
      await screen.findByRole("button", { name: "PDF 저장" }),
    ).toBeVisible();
    expect(document_()).not.toBeNull();
    expect(mocks.build).toHaveBeenCalledTimes(1);
    expect(mocks.build).toHaveBeenCalledWith("e1");
  });

  it("만드는 동안 알리고, 실패하면 다시 시도하지 않고 알린다", async () => {
    notBuiltUntil(() => false);
    let answer = (_: object) => {};
    mocks.build.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderScreen("/premium/my/reports/selfeval/e1");

    expect(await screen.findByText("리포트를 만드는 중이에요")).toBeVisible();
    answer({ kind: "error", code: "REPORT_FAILED" });

    expect(
      await screen.findByText(
        "리포트를 만들지 못했어요. 잠시 뒤 다시 열어 주세요",
      ),
    ).toBeVisible();
    expect(mocks.build).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("다른 요청이 만드는 중이면 끝날 때까지 기다렸다가 보인다", async () => {
    let built = false;
    notBuiltUntil(() => built);
    mocks.build.mockResolvedValue({ kind: "error", code: "REPORT_BUSY" });
    mocks.stored.mockImplementation(async () => {
      built = true;
      return { kind: "ok", data: { report: { status: "ready" } } };
    });
    renderScreen("/premium/my/reports/selfeval/e1");

    expect(
      await screen.findByRole("button", { name: "PDF 저장" }),
    ).toBeVisible();
    expect(mocks.build).toHaveBeenCalledTimes(1);
  });

  it("학부모가 열면 만들지 않는다", async () => {
    state.memberType = "parent";
    fail(404, "PREMIUM_REPORT_NOT_BUILT");
    renderScreen("/premium/my/reports/selfeval/e1?studentId=child-1");

    await screen.findByText(/학생이 MY서비스에서/);
    expect(mocks.build).not.toHaveBeenCalled();
  });
});

describe("자기평가 PDF", () => {
  it("파일 이름은 학생 화면처럼 과목이다", async () => {
    view = selfeval;
    renderScreen("/premium/my/reports/selfeval/e1");

    fireEvent.click(await screen.findByRole("button", { name: "PDF 저장" }));

    expect(mocks.print).toHaveBeenCalledWith(
      "자기평가서_생명과학",
      expect.anything(),
    );
  });
});
