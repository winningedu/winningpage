import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ memberType: "student" }));
const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ session: { user: { id: "u1" } }, isReady: true }),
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

import { ApiError } from "@/lib/http/client";
import Overview from "@/premium/Overview";

const sheet = (patch: object = {}) => ({
  student: { name: "김하나", loginId: null, grade: null },
  dday: null,
  progress: {
    doneCount: 1,
    services: {
      diagnosis: "done",
      goal: "not_started",
      growth: "not_started",
      performance: "not_started",
      selfeval: "not_started",
      inquiry: "not_started",
    },
  },
  materials: { schoolYear: 2026, items: [] },
  ...patch,
});

const NO_CONSENT = "학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요";

let answer: ReturnType<typeof sheet>;

function renderScreen(url = "/premium/overview") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Overview />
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

const materialsLink = () => screen.getByRole("link", { name: "자료함" });

beforeEach(() => {
  state.memberType = "student";
  answer = sheet();
  mocks.get.mockReset().mockImplementation((url: string) =>
    url === "premium/children"
      ? {
          children: [
            { id: "child-1", name: "첫째" },
            { id: "child-2", name: "둘째" },
          ],
        }
      : answer,
  );
});

describe("프리미엄 학생종합현황표 화면", () => {
  it("학생에게 자기 표와 프리미엄 자료함 링크를 보인다", async () => {
    renderScreen();
    expect(await screen.findByText("완료 1/6")).toBeVisible();
    expect(materialsLink()).toHaveAttribute("href", "/premium/materials");
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/overview",
      expect.anything(),
    );
    expect(screen.queryByText(NO_CONSENT)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("학부모는 고른 자녀의 표를 보고, 자료함도 같은 자녀로 연다", async () => {
    state.memberType = "parent";
    renderScreen("/premium/overview?studentId=child-2");
    expect(await screen.findByText("완료 1/6")).toBeVisible();
    expect(screen.getByText("둘째 학부모")).toBeVisible();
    expect(mocks.get).toHaveBeenCalledWith(
      "premium/overview?studentId=child-2",
      expect.anything(),
    );
    expect(materialsLink()).toHaveAttribute(
      "href",
      "/premium/materials?studentId=child-2",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("선택 동의가 없는 학부모에게는 빈 표 대신 안내 한 줄을 보인다", async () => {
    state.memberType = "parent";
    answer = sheet({ progress: undefined, materials: undefined });
    renderScreen();
    expect(await screen.findByText(NO_CONSENT)).toBeVisible();
    expect(screen.queryByText("서비스 진행")).toBeNull();
    expect(screen.queryByRole("link", { name: "자료함" })).toBeNull();
  });

  it("일부 구간만 받은 학부모에게는 받은 것만 보이고 이유를 적지 않는다", async () => {
    state.memberType = "parent";
    answer = sheet({ progress: undefined });
    renderScreen();
    expect(await screen.findByRole("link", { name: "자료함" })).toBeVisible();
    expect(screen.queryByText("서비스 진행")).toBeNull();
    expect(screen.queryByText(NO_CONSENT)).toBeNull();
  });

  it("거절되면 서버의 문구를 보인다", async () => {
    mocks.get.mockImplementation(() => {
      throw new ApiError({
        status: 403,
        code: "PREMIUM_NOT_MEMBER",
        detail: "볼 수 없는 학생이에요.",
      });
    });
    renderScreen();
    expect(
      await screen.findByRole("heading", { name: "볼 수 없는 학생이에요." }),
    ).toBeVisible();
  });
});

describe("재조회", () => {
  it("받은 뒤 종합현황표 재조회가 실패해도 화면은 그대로다", async () => {
    const client = renderScreen();
    await screen.findByText("완료 1/6");
    mocks.get.mockImplementation(() => {
      throw new ApiError({ status: 500, code: "ERROR", detail: "실패" });
    });
    await refetch(client);
    expect(screen.getByText("완료 1/6")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
