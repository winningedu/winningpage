import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ChildrenTab from "@/components/mypage/parent/ChildrenTab";

const { siteMock, mocks } = vi.hoisted(() => ({
  siteMock: {
    key: "winning",
    get linkCodeName() {
      return this.key === "schoolmentor" ? "학생 고유코드" : "연결코드";
    },
    features: { studentEnrollment: true },
  },
  mocks: { get: vi.fn() },
}));

vi.mock("@/config/site", () => ({ site: siteMock }));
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

function renderTab() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <ChildrenTab />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.get.mockResolvedValue({ items: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(cleanup);

describe("ChildrenTab 코드 명칭", () => {
  it("스쿨멘토는 학생 고유코드로 자녀를 찾는다", async () => {
    siteMock.key = "schoolmentor";
    const { container } = renderTab();

    expect(
      await screen.findByText("학생 고유코드로 자녀 찾기"),
    ).toBeInTheDocument();
    expect(container.textContent).not.toContain("연결코드");
  });

  it("위닝에듀는 연결코드로 자녀를 찾는다", async () => {
    siteMock.key = "winning";
    renderTab();

    expect(await screen.findByText("연결코드로 자녀 찾기")).toBeInTheDocument();
  });
});

describe("ChildrenTab 목록", () => {
  it("자녀 목록을 /api/mypage/children 에서 읽어 보여준다", async () => {
    mocks.get.mockResolvedValue({
      items: [
        {
          link_id: "l1",
          student_profile_id: "s1",
          link_status: "approved",
          linked_at: "2026-03-01T00:00:00Z",
          student_name: "김철수",
          school_type: "고등학교",
          school_name: "위닝고",
          services: [],
        },
      ],
    });
    renderTab();

    expect(await screen.findByText("김철수")).toBeInTheDocument();
    expect(mocks.get.mock.calls[0]?.[0]).toBe("mypage/children");
    expect(mocks.get.mock.calls[0]?.[1]).toHaveProperty("signal");
  });

  it("읽기에 실패하면 안내 문구와 빈 상태를 보여준다", async () => {
    mocks.get.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "x" }),
    );
    renderTab();

    expect(
      await screen.findByText(
        "자녀 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("아직 연결된 자녀가 없어요")).toBeInTheDocument();
  });
});
