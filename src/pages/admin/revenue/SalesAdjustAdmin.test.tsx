// 매출조정과 매출취소 화면(REV-05).

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: { get: http.get, post: http.post },
}));

import SalesAdjustAdmin from "@/pages/admin/revenue/SalesAdjustAdmin";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

let adjustments: unknown[] = [];
let cancellations: unknown[] = [];
let targets: unknown[] = [];

beforeEach(() => {
  adjustments = [];
  cancellations = [];
  targets = [];
  http.get.mockImplementation((path: string) => ({
    json: async () => {
      if (path.endsWith("/targets")) return { items: targets };
      if (path.endsWith("/cancellations")) return { items: cancellations };
      return { items: adjustments };
    },
  }));
});

afterEach(() => {
  vi.clearAllMocks();
});

function renderScreen({ canEdit = true } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SectionEditAccessProvider value={canEdit}>
        <SalesAdjustAdmin />
      </SectionEditAccessProvider>
    </QueryClientProvider>,
  );
}

describe("매출조정/매출취소 화면", () => {
  test("매입 확정 건은 환불관리로 보내라는 배너를 위에 둔다", () => {
    renderScreen();

    expect(screen.getByRole("note")).toHaveTextContent(
      "이미 결제 매입이 확정된 건은 여기서 취소하지 말고 환불관리(환불처리)로 진행해주세요. 매출조정/매출취소는 매입 확정 전 오류, 중복결제 등 내부 정정 용도입니다.",
    );
  });
});
