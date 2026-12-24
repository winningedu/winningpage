import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  cases: [] as unknown[],
  case: null as unknown,
  rates: [] as unknown[],
  logos: [] as unknown[],
  special: [] as unknown[],
  calls: [] as { path: string; options: unknown }[],
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/board/admissionApi.testkit")).admissionApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    api,
  ),
);

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import AdmissionBoard from "@/pages/AdmissionBoard";

function renderAt(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/admission/:category" element={<AdmissionBoard />} />
        <Route path="/admission/:category/:id" element={<AdmissionBoard />} />
      </Routes>
    </MemoryRouter>,
    { wrapper: QueryTestProvider },
  );
}

beforeEach(() => {
  api.cases = [];
  api.case = null;
  api.calls = [];
});

describe("AdmissionBoard 목록", () => {
  it("카테고리 글 목록을 signal 과 함께 읽어 그린다", async () => {
    api.cases = [{ id: 1, category: "essay", title: "논술 안내" }];
    renderAt("/admission/essay");
    expect(await screen.findByText("논술 안내")).toBeInTheDocument();
    expect(api.calls).toEqual([
      {
        path: "board/admission-cases",
        options: {
          searchParams: { category: "essay" },
          signal: expect.any(AbortSignal),
        },
      },
    ]);
  });

  it("글이 없으면 빈 안내를 보인다", async () => {
    renderAt("/admission/essay");
    expect(
      await screen.findByText("등록된 게시글이 없습니다."),
    ).toBeInTheDocument();
  });
});

describe("AdmissionBoard 상세", () => {
  it("글 한 건을 읽어 그리고 목록은 읽지 않는다", async () => {
    api.case = { id: 7, category: "essay", title: "상세 제목" };
    renderAt("/admission/essay/7");
    expect(
      await screen.findByRole("heading", { name: "상세 제목" }),
    ).toBeInTheDocument();
    expect(api.calls.map((call) => call.path)).toEqual([
      "board/admission-case",
    ]);
  });

  it("서버가 404 를 주면 글을 찾을 수 없다고 안내한다", async () => {
    renderAt("/admission/essay/9");
    expect(
      await screen.findByText("게시글을 찾을 수 없습니다."),
    ).toBeInTheDocument();
  });
});
