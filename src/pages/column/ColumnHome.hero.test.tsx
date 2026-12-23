// 인기 칼럼 영역은 큰 카드와 작은 카드 목록의 아래 끝이 맞는다. jsdom은 레이아웃이 없어 간격 클래스로 확인한다.
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { columnTitle: "교육칼럼", features: { columnVideo: false } },
}));
vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/board/boardApi.testkit")).boardApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    {
      columns: [
        { id: "1", title: "큰 글" },
        { id: "2", title: "작은 글" },
      ],
      categories: [],
      column: null,
    },
  ),
);

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import ColumnHome from "@/pages/column/ColumnHome";

describe("ColumnHome 인기 칼럼", () => {
  it("넓은 화면에서 작은 카드 사이를 2.15rem 띄운다", async () => {
    render(
      <MemoryRouter>
        <ColumnHome />
      </MemoryRouter>,
      { wrapper: QueryTestProvider },
    );
    const links = await screen.findAllByRole("link", { name: /작은 글/ });
    const list = links[0]?.parentElement;
    expect(list).toHaveClass("gap-6", "wide:gap-[2.15rem]", "wide:w-116");
  });
});
