import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  memberType: "student",
  parentName: "",
}));
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ session: { user: { id: "u1" } }, isReady: true }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({
    data: {
      role: "user",
      member_type: state.memberType,
      name: state.parentName,
    },
    isError: false,
  }),
}));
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
import MyServices from "@/premium/MyServices";

const report = (service: string, id: string | null) => ({
  service,
  id,
  completedAt: "2026-03-01T00:00:00Z",
  stage: "result",
});

const data = (patch: object = {}) => ({
  student: { name: "김하나" },
  period: { startDate: "2026-01-02", endDate: "2026-05-31" },
  dday: null,
  renewalRequested: false,
  progress: {
    diagnosis: "done",
    goal: "not_started",
    growth: "in_progress",
    performance: "done",
    selfeval: "not_started",
    inquiry: "not_started",
  },
  reports: [
    report("performance", "p1"),
    report("diagnosis", "d2"),
    report("diagnosis", "d1"),
  ],
  ...patch,
});

let mine: ReturnType<typeof data>;
let childList: { id: string; name: string }[];

function Address() {
  const { search } = useLocation();
  const type = useNavigationType();
  return <span data-testid="address">{`${type} ${search}`}</span>;
}

const address = () => screen.getByTestId("address");

function renderScreen(url = "/premium/my") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <MyServices />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

// 창 포커스 등으로 일어나는 재조회. 결과가 화면에 반영될 때까지 기다린다.
const refetch = (client: QueryClient) =>
  act(async () => {
    await client.refetchQueries();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const row = async (name: string) => {
  const header = await screen.findByRole("rowheader", { name });
  return within(header.closest("tr") as HTMLElement);
};

const cells = async (name: string) =>
  (await row(name)).getAllByRole("cell").map((cell) => cell.textContent);

const renewButton = () =>
  screen.queryByRole("button", { name: "재등록 상담 신청" });

beforeEach(() => {
  state.memberType = "student";
  state.parentName = "";
  mine = data();
  childList = [{ id: "child-1", name: "첫째" }];
  mocks.post.mockReset().mockResolvedValue({ requestId: 1 });
  mocks.get
    .mockReset()
    .mockImplementation((url: string) =>
      url === "premium/children" ? { children: childList } : mine,
    );
});

describe("프리미엄 MY서비스", () => {
  it("6개 서비스의 설계, 평가, 결과리포트 세 칸을 상태대로 보인다(MY-001)", async () => {
    renderScreen();
    expect(await cells("학습진단")).toEqual(["완료", "완료", "보기"]);
    expect(await cells("목표관리")).toEqual(["작성 전", "대기", "준비 중"]);
    expect(await cells("성장설계")).toEqual(["완료", "진행 중", "준비 중"]);
    expect(await cells("수행평가")).toEqual(["완료", "완료", "보기"]);
    expect(await cells("자기평가")).toEqual(["작성 전", "대기", "준비 중"]);
    expect(await cells("심화탐구")).toEqual(["작성 전", "대기", "준비 중"]);
  });

  it("보기는 프리미엄 사이트 안의 가장 새 결과 화면을 연다", async () => {
    renderScreen();
    expect(
      (await row("학습진단")).getByRole("link", { name: "보기" }),
    ).toHaveAttribute("href", "/learning-diagnosis/report/d2");
    expect(
      (await row("수행평가")).getByRole("link", { name: "보기" }),
    ).toHaveAttribute("href", "/premium/my/reports/performance/p1");
  });

  it("이용 기간과, 보기가 있는 서비스 수와 같은 결과리포트 수를 보인다(MY-003)", async () => {
    renderScreen();
    expect(await screen.findByText("2026-01-02 ~ 2026-05-31")).toBeVisible();
    expect(screen.getByText("2 / 6")).toBeVisible();
    expect(
      within(screen.getByRole("table")).getAllByRole("link", { name: "보기" }),
    ).toHaveLength(2);
    expect(screen.queryByText(/등급|실시간/)).toBeNull();
  });

  it.each([
    [null, null],
    [60, "이용 종료까지 D-60 (2026-05-31)"],
    [0, "이용 종료까지 D-0 (2026-05-31)"],
  ])("남은 날수가 %s 면 배너는 %s 이다(MY-004)", async (dday, banner) => {
    mine = data({ dday });
    renderScreen();
    await row("학습진단");
    if (banner === null) {
      expect(screen.queryByText(/이용 종료까지/)).toBeNull();
      expect(renewButton()).toBeNull();
    } else {
      expect(screen.getByText(banner)).toBeVisible();
      expect(renewButton()).toBeEnabled();
    }
  });

  it("두 번 눌러도 요청은 한 번이고 보낸 상태를 보인다", async () => {
    mine = data({ dday: 30 });
    let answer = (_value: object) => {};
    mocks.post.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderScreen();
    await row("학습진단");
    const button = renewButton() as HTMLElement;
    fireEvent.click(button);
    await vi.waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    answer({ requestId: 1 });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "재등록 상담 요청을 보냈어요",
    );
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.post).toHaveBeenCalledWith("premium/consult-request", {
      headers: { "Idempotency-Key": expect.any(String) },
    });
    expect(renewButton()).toBeNull();
  });

  it("이미 보낸 요청이 있으면 처음부터 보낸 상태다", async () => {
    mine = data({ dday: 30, renewalRequested: true });
    renderScreen();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "재등록 상담 요청을 보냈어요",
    );
    expect(renewButton()).toBeNull();
  });

  it.each([
    ["PREMIUM_CONSULT_ALREADY_SENT", "status", "재등록 상담 요청을 보냈어요"],
    [
      "ERROR",
      "alert",
      "상담 요청을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요",
    ],
  ])("요청이 %s 로 거절되면 %s 를 보인다", async (code, role, text) => {
    mine = data({ dday: 30 });
    mocks.post.mockRejectedValue(
      new ApiError({ status: 409, code, detail: "실패" }),
    );
    renderScreen();
    await row("학습진단");
    fireEvent.click(renewButton() as HTMLElement);
    expect(await screen.findByRole(role)).toHaveTextContent(text);
  });

  it("학부모는 배너의 날수만 보고 신청 버튼이 없다", async () => {
    state.memberType = "parent";
    mine = data({ dday: 30 });
    renderScreen();
    await row("학습진단");
    expect(screen.getByText(/D-30/)).toBeVisible();
    expect(renewButton()).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/my-services?studentId=child-1",
      expect.anything(),
    );
  });

  it("학부모의 보기는 학습진단과 목표관리는 자녀 화면, 나머지는 리포트 화면을 연다", async () => {
    state.memberType = "parent";
    mine = data({
      reports: [
        report("diagnosis", "d2"),
        report("goal", null),
        report("growth", "g1"),
        report("performance", "p1"),
        report("selfeval", "e1"),
        report("inquiry", "i1"),
      ],
    });
    renderScreen();
    const hrefs = [];
    for (const name of [
      "학습진단",
      "목표관리",
      "성장설계",
      "수행평가",
      "자기평가",
      "심화탐구",
    ]) {
      hrefs.push(
        (await row(name))
          .getByRole("link", { name: "보기" })
          .getAttribute("href"),
      );
    }
    expect(hrefs).toEqual([
      "/mypage/children/child-1/report/diagnosis/d2",
      "/mypage/children/child-1/report",
      "/premium/my/reports/growth/g1?studentId=child-1",
      "/premium/my/reports/performance/p1?studentId=child-1",
      "/premium/my/reports/selfeval/e1?studentId=child-1",
      "/premium/my/reports/inquiry/i1?studentId=child-1",
    ]);
    expect(screen.queryByText("학생 계정에서 볼 수 있어요")).toBeNull();
  });

  it("학생의 목표관리 보기는 옆 메뉴 없는 리포트 화면을 연다", async () => {
    mine = data({ reports: [report("goal", null)] });
    renderScreen();
    expect(
      (await row("목표관리")).getByRole("link", { name: "보기" }),
    ).toHaveAttribute("href", "/premium/my/reports/goal");
  });

  it("선택 동의가 없는 학부모에게는 표 대신 안내 한 줄과 이용 기간만 보인다", async () => {
    state.memberType = "parent";
    mine = data({ progress: undefined, reports: undefined });
    renderScreen();
    expect(
      await screen.findByText(
        "학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요",
      ),
    ).toBeVisible();
    expect(screen.getByText("2026-01-02 ~ 2026-05-31")).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("결과리포트")).toBeNull();
  });

  it.each([
    ["", "첫째 학부모"],
    ["이보호", "이보호"],
  ])("학부모 이름이 '%s' 이면 '%s' 로 보인다(PAR-001)", async (name, shown) => {
    state.memberType = "parent";
    state.parentName = name;
    renderScreen();
    expect(await screen.findByText(shown)).toBeVisible();
    expect(screen.queryByRole("navigation", { name: "자녀 선택" })).toBeNull();
  });

  it("자녀가 둘이면 고를 수 있고 고른 자녀를 주소에서 읽는다", async () => {
    state.memberType = "parent";
    childList = [
      { id: "child-1", name: "첫째" },
      { id: "child-2", name: "둘째" },
    ];
    renderScreen("/premium/my?studentId=child-2");
    await row("학습진단");
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/my-services?studentId=child-2",
      expect.anything(),
    );
    const picker = within(
      screen.getByRole("navigation", { name: "자녀 선택" }),
    );
    fireEvent.click(picker.getByRole("link", { name: "첫째" }));
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "premium/my-services?studentId=child-1",
        expect.anything(),
      ),
    );
  });

  it("계약 학부모가 아니면 서버의 거절 문구를 보인다", async () => {
    state.memberType = "parent";
    mocks.get.mockImplementation(() => {
      throw new ApiError({
        status: 403,
        code: "PREMIUM_NOT_MEMBER",
        detail: "프리미엄 이용 대상이 아니에요.",
      });
    });
    renderScreen();
    expect(
      await screen.findByRole("heading", {
        name: "프리미엄 이용 대상이 아니에요.",
      }),
    ).toBeVisible();
  });

  it("자녀 목록이 404 면 장애가 아니라 서버의 거절 문구를 보인다", async () => {
    state.memberType = "parent";
    mocks.get.mockImplementation(() => {
      throw new ApiError({
        status: 404,
        code: "NOT_FOUND",
        detail: "자료를 찾을 수 없어요.",
      });
    });
    renderScreen();
    expect(
      await screen.findByRole("heading", { name: "자료를 찾을 수 없어요." }),
    ).toBeVisible();
  });

  it("주소의 자녀가 내 자녀가 아니면 거절을 보이고 다른 자녀를 읽지 않는다", async () => {
    state.memberType = "parent";
    mocks.get.mockImplementation((url: string) => {
      if (url === "premium/children") return { children: childList };
      throw new ApiError({
        status: 404,
        code: "NOT_FOUND",
        detail: "자료를 찾을 수 없어요.",
      });
    });
    renderScreen("/premium/my?studentId=other");
    expect(
      await screen.findByRole("heading", { name: "자료를 찾을 수 없어요." }),
    ).toBeVisible();
    expect(mocks.get).not.toHaveBeenCalledWith(
      "premium/my-services?studentId=child-1",
      expect.anything(),
    );
  });
});

const history = async () =>
  within(await screen.findByRole("region", { name: "리포트 이력" }));

describe("상태 없이 리포트만 온 학부모", () => {
  it("결과리포트 수와 칸을 보이고 설계, 평가 칸과 동의 안내는 없다", async () => {
    state.memberType = "parent";
    mine = data({ progress: undefined });
    renderScreen();
    expect(await cells("학습진단")).toEqual(["보기"]);
    expect(
      within(screen.getByRole("table"))
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["서비스", "결과리포트"]);
    expect(screen.getByText("2 / 6")).toBeVisible();
    expect(screen.queryByText(/선택 동의가 있을 때/)).toBeNull();
  });
});

describe("리포트 이력(MY-005)", () => {
  const at = (service: string, id: string, completedAt: string) => ({
    service,
    id,
    completedAt,
    stage: "result",
  });

  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  beforeEach(() => {
    process.env.TZ = "Asia/Seoul"; // tz-literal-ok: 날짜가 UTC 와 갈리는 보는 사람 시간대
    mine = data({
      reports: [
        // 서울에서는 3월 3일이고 UTC 로는 3월 2일이다.
        at("performance", "p1", "2026-03-02T15:30:00Z"),
        at("diagnosis", "d2", "2026-03-02T00:00:00Z"),
        at("diagnosis", "d1", "2026-03-01T00:00:00Z"),
      ],
    });
  });

  it("완료한 리포트를 받은 순서(최신순)로 서비스와 날짜와 함께 보인다", async () => {
    renderScreen();
    const items = (await history()).getAllByRole("listitem");
    expect(
      items.map((item) => [
        item.textContent,
        within(item).getByRole("link").getAttribute("href"),
      ]),
    ).toEqual([
      ["수행평가2026. 3. 3.보기", "/premium/my/reports/performance/p1"],
      ["학습진단2026. 3. 2.보기", "/learning-diagnosis/report/d2"],
      ["학습진단2026. 3. 1.보기", "/learning-diagnosis/report/d1"],
    ]);
  });

  it("표의 보기는 이력에 있는 그 서비스의 가장 새 리포트와 같다", async () => {
    renderScreen();
    const items = (await history()).getAllByRole("listitem");
    for (const name of ["학습진단", "수행평가"]) {
      const newest = items.find((item) => item.textContent?.startsWith(name));
      expect((await row(name)).getByRole("link").getAttribute("href")).toBe(
        within(newest as HTMLElement)
          .getByRole("link")
          .getAttribute("href"),
      );
    }
  });

  it("상태 없이 리포트만 와도 이력을 보인다", async () => {
    state.memberType = "parent";
    mine = data({ progress: undefined });
    renderScreen();
    expect((await history()).getAllByRole("listitem")).toHaveLength(3);
  });

  it("학부모의 이력도 그 자녀의 리포트 화면을 연다", async () => {
    state.memberType = "parent";
    renderScreen();
    const items = (await history()).getAllByRole("listitem");
    expect(within(items[0] as HTMLElement).getByRole("link")).toHaveAttribute(
      "href",
      "/premium/my/reports/performance/p1?studentId=child-1",
    );
  });

  it("완료한 리포트가 없으면 한 줄로 알린다", async () => {
    mine = data({ reports: [] });
    renderScreen();
    expect(
      (await history()).getByText("아직 완성한 리포트가 없어요"),
    ).toBeVisible();
  });
});

describe("재조회", () => {
  it("받은 뒤 MY서비스 재조회가 실패해도 화면은 그대로다", async () => {
    const client = renderScreen();
    await screen.findByText("2 / 6");
    mocks.get.mockImplementation(() => {
      throw new ApiError({ status: 500, code: "ERROR", detail: "실패" });
    });
    await refetch(client);
    expect(screen.getByText("2 / 6")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("자녀 고르기의 주소", () => {
  beforeEach(() => {
    state.memberType = "parent";
  });

  it.each([["/premium/my"], ["/premium/my?studentId="]])(
    "%s 는 첫 자녀를 기록을 바꿔치기해 주소에 남긴다",
    async (url) => {
      renderScreen(url);
      await row("학습진단");
      expect(address()).toHaveTextContent("REPLACE ?studentId=child-1");
    },
  );

  it("자녀가 한 명이어도 주소의 자녀가 목록에 없으면 자녀 고르기를 보인다", async () => {
    mocks.get.mockImplementation((url: string) => {
      if (url === "premium/children") return { children: childList };
      throw new ApiError({
        status: 404,
        code: "NOT_FOUND",
        detail: "자료를 찾을 수 없어요.",
      });
    });
    renderScreen("/premium/my?studentId=other");
    const nav = await screen.findByRole("navigation", { name: "자녀 선택" });
    expect(within(nav).getByRole("link", { name: "첫째" })).toHaveAttribute(
      "href",
      "/premium/my?studentId=child-1",
    );
  });

  it("목록에 없는 자녀 id 는 바꾸지 않는다", async () => {
    renderScreen("/premium/my?studentId=other");
    await row("학습진단");
    expect(address()).toHaveTextContent("POP ?studentId=other");
  });
});

describe("설계 리포트만 있는 서비스", () => {
  beforeEach(() => {
    mine = data({
      reports: [
        { ...report("performance", "p2"), stage: "design" },
        { ...report("inquiry", "i1"), stage: "design" },
        report("diagnosis", "d1"),
      ],
    });
  });

  it("결과리포트 수에는 세지 않고 표의 보기는 설계 리포트를 연다", async () => {
    renderScreen();
    expect(
      (await row("심화탐구")).getByRole("link", { name: "보기" }),
    ).toHaveAttribute("href", "/premium/my/reports/inquiry/i1");
    expect(screen.getByText("1 / 6")).toBeVisible();
  });

  it("이력에서 설계만 있는 줄은 설계리포트임이 드러난다", async () => {
    renderScreen();
    const items = (await history()).getAllByRole("listitem");
    expect(items.map((item) => item.firstElementChild?.textContent)).toEqual([
      "수행평가 설계리포트",
      "심화탐구 설계리포트",
      "학습진단",
    ]);
  });
});
