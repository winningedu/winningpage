// 칼럼 가져오기 창: 후보를 고르고 하나씩 가져온다.

import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeApiError, on, resetApi } from "@/pages/admin/shared/fakeApi";

vi.mock("@/lib/http/client", async () => {
  const { clientMock } = await import("@/pages/admin/shared/fakeApi");
  return clientMock;
});

vi.mock("@/config/site", () => ({
  site: { columnSourceUrl: "https://source.test" },
}));

import ColumnImportButton from "@/pages/admin/column-import/ColumnImportButton";

const PATH = "admin/column-import";
const column = (n: number) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `칼럼 ${n}`,
  category: "입시",
  created_at: `2026-12-0${n}T03:00:00+00:00`,
});

const onImported = vi.fn();
const click = (element: Element) => fireEvent.click(element);

function openDialog() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ColumnImportButton onImported={onImported} />
    </QueryClientProvider>,
  );
  click(screen.getByRole("button", { name: "위닝에듀 칼럼 가져오기" }));
}

const checkbox = (name: RegExp | string) =>
  screen.getByRole("checkbox", { name });
const submit = () => screen.getByRole("button", { name: "가져오기" });

beforeEach(() => {
  resetApi();
  onImported.mockReset();
  on("GET", PATH, { items: [column(2), column(1)] });
});

afterEach(cleanup);

describe("칼럼 가져오기 창의 목록", () => {
  it("제목, 분류, 날짜를 보이고 처음에는 아무것도 고르지 않는다", async () => {
    openDialog();

    expect(await screen.findByText("칼럼 2")).toBeInTheDocument();
    expect(
      screen.getByText(formatDateTimeDotted(column(2).created_at), {
        exact: false,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("입시", { exact: false })).toHaveLength(2);
    for (const box of screen.getAllByRole("checkbox")) {
      expect(box).not.toBeChecked();
    }
    expect(submit()).toBeDisabled();
  });

  it("전체 선택으로 모두 고르고 푼다", async () => {
    openDialog();
    await screen.findByText("칼럼 2");

    click(checkbox("전체 선택"));
    expect(checkbox(/칼럼 1/)).toBeChecked();
    expect(checkbox(/칼럼 2/)).toBeChecked();

    click(checkbox("전체 선택"));
    expect(checkbox(/칼럼 1/)).not.toBeChecked();
    expect(submit()).toBeDisabled();
  });

  it("불러오는 동안 알린다", async () => {
    on("GET", PATH, () => new Promise(() => {}));
    openDialog();

    expect(screen.getByText("칼럼을 불러오는 중입니다.")).toBeInTheDocument();
  });

  it("불러오지 못하면 서버의 이유와 다시 시도를 보인다", async () => {
    on("GET", PATH, () => {
      throw new FakeApiError(503, "X", "원본을 읽지 못했습니다.");
    });
    openDialog();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "원본을 읽지 못했습니다.",
    );

    on("GET", PATH, { items: [column(1)] });
    click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("칼럼 1")).toBeInTheDocument();
  });

  it("가져올 것이 없으면 알린다", async () => {
    on("GET", PATH, { items: [] });
    openDialog();

    expect(
      await screen.findByText("가져올 칼럼이 없습니다."),
    ).toBeInTheDocument();
  });
});
