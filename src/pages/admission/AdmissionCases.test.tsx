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

vi.mock("@/components/admission/AcceptanceRateHero", () => ({
  default: () => null,
}));
vi.mock("@/components/column/ColumnBody", () => ({
  default: () => <div />,
  hasBlockContent: () => false,
}));
vi.mock("@/components/admission/AdmissionCaseCard", () => ({
  default: ({ row }: { row: { title: string } }) => <p>{row.title}</p>,
}));

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import AdmissionCaseDetail from "@/pages/admission/AdmissionCaseDetail";
import AdmissionCases from "@/pages/admission/AdmissionCases";

beforeEach(() => {
  api.cases = [];
  api.case = null;
  api.calls = [];
});

describe("AdmissionCases", () => {
  it("수시와 정시를 함께 한 번 읽어 카드로 그린다", async () => {
    api.cases = [{ id: 1, category: "susi", title: "합격 사례 A" }];
    render(
      <MemoryRouter initialEntries={["/admission/susi"]}>
        <AdmissionCases />
      </MemoryRouter>,
      { wrapper: QueryTestProvider },
    );
    expect(await screen.findByText("합격 사례 A")).toBeInTheDocument();
    expect(api.calls).toEqual([
      {
        path: "board/admission-cases",
        options: { searchParams: {}, signal: expect.any(AbortSignal) },
      },
    ]);
  });
});

describe("AdmissionCaseDetail", () => {
  function renderDetail() {
    render(
      <MemoryRouter initialEntries={["/admission/case/7"]}>
        <Routes>
          <Route path="/admission/case/:id" element={<AdmissionCaseDetail />} />
        </Routes>
      </MemoryRouter>,
      { wrapper: QueryTestProvider },
    );
  }

  it("글 한 건을 id 로 읽어 제목을 그린다", async () => {
    api.case = { id: 7, category: "susi", title: "상세 사례" };
    renderDetail();
    expect(
      await screen.findByRole("heading", { name: "상세 사례" }),
    ).toBeInTheDocument();
    expect(api.calls).toEqual([
      {
        path: "board/admission-case",
        options: { searchParams: { id: "7" }, signal: expect.any(AbortSignal) },
      },
    ]);
  });

  it("서버가 404 를 주면 글을 찾을 수 없다고 안내한다", async () => {
    renderDetail();
    expect(
      await screen.findByRole("heading", {
        name: "게시글을 찾을 수 없습니다.",
      }),
    ).toBeInTheDocument();
  });
});
