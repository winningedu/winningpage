// 대입모집요강 화면의 읽기: 공개 연도를 읽는 동안은 기본 연도로 자료 목록을 읽고, 연도가 다르게 끝나면 그 연도로 다시 읽는다.
import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  activeYear: 2028 as number | null,
  calls: [] as {
    path: string;
    options: { searchParams?: { year?: number } } | undefined;
  }[],
}));

vi.mock("@/lib/http/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/http/client")>();
  return {
    ...original,
    api: {
      get: (path: string, options?: { searchParams?: { year?: number } }) => ({
        json: async () => {
          state.calls.push({ path, options });
          if (path === "admission/active-year") {
            if (state.activeYear === null) {
              throw new original.ApiError({
                status: 404,
                code: "NOT_FOUND",
                detail: "없음",
              });
            }
            return { year: state.activeYear };
          }
          return { items: [] };
        },
      }),
    },
  };
});

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import AdmissionGuidelines from "@/pages/AdmissionGuidelines";

const indexYears = () =>
  state.calls
    .filter((call) => call.path === "admission/guideline-resource-index")
    .map((call) => call.options?.searchParams?.year);

function renderPage() {
  render(
    <MemoryRouter>
      <AdmissionGuidelines />
    </MemoryRouter>,
    { wrapper: QueryTestProvider },
  );
}

beforeEach(() => {
  state.calls = [];
  state.activeYear = 2028;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("AdmissionGuidelines 읽기", () => {
  it("공개 연도가 기본 연도와 다르면 그 연도로 자료 목록을 다시 읽는다", async () => {
    renderPage();
    await vi.waitFor(() => expect(indexYears()).toEqual([2027, 2028]));
    expect(
      state.calls.filter(
        (call) => call.path === "admission/guideline-universities",
      ),
    ).toHaveLength(1);
  });

  it("공개 연도를 읽지 못하면 기본 연도로만 읽는다", async () => {
    state.activeYear = null;
    renderPage();
    await vi.waitFor(() =>
      expect(
        state.calls.some((call) => call.path === "admission/active-year"),
      ).toBe(true),
    );
    await vi.waitFor(() => expect(indexYears()).toEqual([2027]));
  });
});
