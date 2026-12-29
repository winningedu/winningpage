import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  memberType: "student",
  profileError: false,
}));
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ session: { user: { id: "u1" } }, isReady: true }),
}));
vi.mock("@/lib/mypage/hooks", () => ({
  useMyProfile: () => ({
    data: { role: "user", member_type: state.memberType },
    isError: state.profileError,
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
import Materials from "@/premium/Materials";

const summary = {
  schoolYear: 2026,
  items: PREMIUM_ITEMS.map(({ item, rounds }) => ({
    item,
    rounds: rounds.map((_, index) => {
      const filled = item === "내신결과 상담" && index === 0;
      const applied = item === "수시면접";
      return {
        round: index + 1,
        roundId: filled ? "r-1" : null,
        status: filled || applied ? "등록" : null,
        materialCount: filled ? 1 : 0,
        lastUploadedAt: filled ? "2026-05-06T03:00:00Z" : null,
      };
    }),
  })),
};

const material = (patch: object) => ({
  id: "m-1",
  kind: "정기",
  item: "내신결과 상담",
  roundId: "r-1",
  round: 1,
  fileName: "1학기.pdf",
  sizeBytes: 10,
  format: "pdf",
  createdAt: "2026-05-06T03:00:00Z",
  ...patch,
});

const children = {
  children: [
    { id: "child-1", name: "첫째" },
    { id: "child-2", name: "둘째" },
  ],
};

function Location() {
  const { pathname, search } = useLocation();
  return <p data-testid="location">{pathname + search}</p>;
}

function renderScreen(
  url = "/premium/materials",
  screenElement = <Materials />,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        {screenElement}
        <Location />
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
const failure = (status: number, detail = "실패") =>
  new ApiError({ status, code: "ERROR", detail });

const section = async (name: string) =>
  within(await screen.findByRole("region", { name }));

beforeEach(() => {
  state.memberType = "student";
  state.profileError = false;
  mocks.post.mockReset();
  mocks.get.mockReset().mockImplementation((url: string) => {
    if (url === "premium/children") return children;
    if (url.startsWith("premium/materials/summary")) return summary;
    return {
      items: [
        material({}),
        material({
          id: "m-2",
          kind: "안내문",
          item: "학교",
          roundId: null,
          round: null,
          fileName: "안내.pdf",
        }),
      ],
    };
  });
});

describe("프리미엄 자료함", () => {
  it("항목마다 날짜, 자료 수, 내려받기를 보이고 없으면 준비 중이다(RPT-003)", async () => {
    renderScreen();
    const regular = await section("내신결과 상담");
    expect(await regular.findByText("1학기.pdf")).toBeInTheDocument();
    expect(regular.getByText("자료 1개, 최근 2026-05-06")).toBeInTheDocument();
    expect(regular.getAllByText("준비 중")).toHaveLength(3);
    expect(regular.getByRole("button", { name: "내려받기" })).toBeEnabled();
    const guide = await section("학교 안내문");
    expect(guide.getByText("안내.pdf")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /올리기|지우기|삭제/ }),
    ).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/materials?studentId=u1",
      expect.anything(),
    );
  });

  it("자료함에는 첨삭 결과 칸이 있다", async () => {
    renderScreen();
    expect(
      (await section("첨삭 결과")).getByText("준비 중"),
    ).toBeInTheDocument();
  });

  it("옵션마다 신청 여부를 보인다(RPT-002)", async () => {
    renderScreen();
    expect((await section("수시면접")).getByText("신청함")).toBeInTheDocument();
    expect(
      (await section("미술활동보고서")).getByText("신청 전"),
    ).toBeInTheDocument();
  });

  it("신청하지 않은 옵션에서 상담을 요청한다(P14)", async () => {
    mocks.post.mockResolvedValue({ requestId: 1 });
    renderScreen();
    const applied = await section("수시면접");
    expect(
      applied.queryByRole("button", { name: "신청 상담 요청" }),
    ).toBeNull();
    const art = await section("미술활동보고서");
    fireEvent.click(art.getByRole("button", { name: "신청 상담 요청" }));
    expect(await art.findByRole("status")).toHaveTextContent(
      "상담 요청을 보냈어요",
    );
    expect(mocks.post).toHaveBeenCalledWith(
      "premium/consult-request/option",
      expect.objectContaining({ json: { item: "미술활동보고서" } }),
    );
    expect(
      (await section("내신결과 상담")).queryByRole("button", {
        name: "신청 상담 요청",
      }),
    ).toBeNull();
  });

  it("거절 사유를 그대로 보인다", async () => {
    mocks.post.mockRejectedValue(
      new ApiError({
        status: 409,
        code: "PREMIUM_CONSULT_REJECTED",
        detail: "고3 학생만 신청할 수 있는 서비스예요.",
      }),
    );
    renderScreen();
    const card = await section("수시카드 리포트");
    fireEvent.click(card.getByRole("button", { name: "신청 상담 요청" }));
    expect(await card.findByRole("alert")).toHaveTextContent(
      "고3 학생만 신청할 수 있는 서비스예요.",
    );
  });

  it("학부모는 고른 자녀의 자료를 보고 상담 요청 버튼이 없다", async () => {
    state.memberType = "parent";
    renderScreen();
    expect(
      await (await section("내신결과 상담")).findByText("1학기.pdf"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "신청 상담 요청" })).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/materials?studentId=child-1",
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("link", { name: "둘째" }));
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "premium/materials?studentId=child-2",
        expect.anything(),
      ),
    );
  });

  it("동의 없는 학부모에게는 403 화면을 보인다(RPT-005)", async () => {
    state.memberType = "parent";
    mocks.get.mockImplementation((url: string) => {
      if (url === "premium/children") return children;
      throw new ApiError({
        status: 403,
        code: "FORBIDDEN",
        detail: "자녀의 자료를 볼 수 있는 동의가 없어요.",
      });
    });
    renderScreen();
    expect(
      await screen.findByRole("heading", {
        name: "자녀의 자료를 볼 수 있는 동의가 없어요.",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it.each([
    ["요약", "premium/materials/summary"],
    ["목록", "premium/materials?"],
  ])("받은 뒤 %s 재조회가 실패해도 화면은 그대로다", async (_label, path) => {
    const client = renderScreen();
    await (await section("내신결과 상담")).findByText("1학기.pdf");
    const answer = mocks.get.getMockImplementation() as (url: string) => object;
    mocks.get.mockImplementation((url: string) => {
      if (url.startsWith(path)) throw failure(500);
      return answer(url);
    });
    await refetch(client);
    expect(screen.getByText("1학기.pdf")).toBeInTheDocument();
    expect(screen.getByText("2026학년도")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("받은 뒤 재조회가 403 이면 안내로 바꾼다", async () => {
    const client = renderScreen();
    await (await section("내신결과 상담")).findByText("1학기.pdf");
    mocks.get.mockRejectedValue(failure(403, "볼 수 없는 자료예요."));
    await refetch(client);
    expect(
      screen.getByRole("heading", { name: "볼 수 없는 자료예요." }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("받은 뒤 재조회가 404 면 안내로 바꾼다", async () => {
    const client = renderScreen();
    await (await section("내신결과 상담")).findByText("1학기.pdf");
    mocks.get.mockRejectedValue(failure(404, "없는 학생이에요."));
    await refetch(client);
    expect(
      screen.getByRole("heading", { name: "없는 학생이에요." }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("다른 학년도를 읽지 못하면 학년도 고르기 아래에 오류를 보인다", async () => {
    const answer = mocks.get.getMockImplementation() as (url: string) => object;
    mocks.get.mockImplementation((url: string) => {
      if (url.endsWith("schoolYear=2025")) throw failure(500);
      return answer(url);
    });
    renderScreen();
    fireEvent.click(await screen.findByRole("button", { name: "이전 학년도" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("실패");
    expect(screen.getByText("2025학년도")).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "다음 학년도" }));
    expect(await section("내신결과 상담")).toBeDefined();
  });

  it("첫 요청부터 실패하면 오류 한 줄만 보인다", async () => {
    mocks.get.mockImplementation(() => {
      throw failure(500);
    });
    renderScreen();
    expect(await screen.findByRole("alert")).toHaveTextContent("실패");
    expect(screen.queryByRole("button", { name: "이전 학년도" })).toBeNull();
  });

  it("받은 내 정보는 재조회가 실패해도 화면을 바꾸지 않는다", async () => {
    state.memberType = "parent";
    state.profileError = true;
    renderScreen();
    expect(
      await (await section("내신결과 상담")).findByText("1학기.pdf"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("받은 자녀 목록은 재조회가 실패해도 화면을 바꾸지 않는다", async () => {
    state.memberType = "parent";
    const client = renderScreen();
    await (await section("내신결과 상담")).findByText("1학기.pdf");
    const answer = mocks.get.getMockImplementation() as (url: string) => object;
    mocks.get.mockImplementation((url: string) => {
      if (url === "premium/children") throw failure(500);
      return answer(url);
    });
    await refetch(client);
    expect(screen.getByText("1학기.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("고른 자녀는 주소에서 읽는다", async () => {
    state.memberType = "parent";
    renderScreen("/premium/materials?studentId=child-2");
    await section("내신결과 상담");
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/materials?studentId=child-2",
      expect.anything(),
    );
    expect(mocks.get).not.toHaveBeenCalledWith(
      "premium/materials?studentId=child-1",
      expect.anything(),
    );
  });
});

describe("정기 리포트 화면", () => {
  const renderReports = () =>
    renderScreen("/premium/reports", <Materials view="regular" />);

  it("정기 항목과 학교 안내문만 보이고 옵션 항목과 상담 요청 버튼이 없다", async () => {
    renderReports();
    await section("학교 안내문");
    expect(
      screen.getByRole("heading", { level: 1, name: "정기 리포트" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("region").map((r) => r.getAttribute("aria-label")),
    ).toEqual(["내신결과 상담", "연간 성장결과", "학교 안내문"]);
    expect(screen.queryByRole("button", { name: "신청 상담 요청" })).toBeNull();
  });

  it("학부모가 자녀를 바꿔도 정기 리포트 주소에 남는다", async () => {
    state.memberType = "parent";
    renderReports();
    await section("내신결과 상담");
    fireEvent.click(screen.getByRole("link", { name: "둘째" }));
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "premium/materials?studentId=child-2",
        expect.anything(),
      ),
    );
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/premium/reports?studentId=child-2",
    );
  });
});

describe("옵션 서비스 화면", () => {
  const renderOptions = () =>
    renderScreen("/premium/options", <Materials view="options" />);

  it("옵션 항목만 보이고 정기 항목, 첨삭 결과, 학교 안내문이 없다", async () => {
    renderOptions();
    await section("수시면접");
    expect(
      screen.getByRole("heading", { level: 1, name: "옵션 서비스" }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("region").map((r) => r.getAttribute("aria-label")),
    ).toEqual([
      "수시카드 리포트",
      "수시면접",
      "자기소개서(과기원, 사관학교)",
      "미술활동보고서",
    ]);
  });

  it("신청하지 않은 옵션에서 상담을 요청한다", async () => {
    mocks.post.mockResolvedValue({ requestId: 1 });
    renderOptions();
    const art = await section("미술활동보고서");
    fireEvent.click(art.getByRole("button", { name: "신청 상담 요청" }));
    expect(await art.findByRole("status")).toHaveTextContent(
      "상담 요청을 보냈어요",
    );
  });

  it("학부모가 자녀를 바꿔도 옵션 서비스 주소에 남는다", async () => {
    state.memberType = "parent";
    renderOptions();
    await section("수시면접");
    fireEvent.click(screen.getByRole("link", { name: "둘째" }));
    await vi.waitFor(() =>
      expect(mocks.get).toHaveBeenCalledWith(
        "premium/materials?studentId=child-2",
        expect.anything(),
      ),
    );
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/premium/options?studentId=child-2",
    );
  });
});
