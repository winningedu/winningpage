// 검색 테스트 다이얼로그는 검색 중에 닫히지 않고, 바깥을 눌러서는 닫히지 않는다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/pages/admin/knowledge/api", () => ({ postSearchPreview: vi.fn() }));

import * as api from "@/pages/admin/knowledge/api";
import SearchPreview from "@/pages/admin/knowledge/search/SearchPreview";
import { renderWithQuery } from "@/pages/admin/knowledge/testKit";

const config = {
  title: "위닝 수행 주제 DB",
  fixedValues: { knowledge_type: "topic_pattern" },
};

const TITLE = "위닝 수행 주제 DB 검색 테스트";

async function openDialog() {
  renderWithQuery(<SearchPreview config={config} />);
  fireEvent.click(screen.getByRole("button", { name: "검색 테스트" }));
  return screen.findByRole("dialog", { name: TITLE });
}

async function startSearch() {
  vi.mocked(api.postSearchPreview).mockReturnValue(new Promise(() => {}));
  await openDialog();
  fireEvent.click(screen.getByRole("button", { name: "검색" }));
  await screen.findByRole("button", { name: "검색 중" });
}

function pressEscape() {
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: "Escape",
  });
}

function pressOutside() {
  const backdrop = document.querySelector('[data-slot="dialog-overlay"]');
  expect(backdrop).not.toBeNull();
  fireEvent.pointerDown(backdrop as Element);
  fireEvent.mouseDown(backdrop as Element);
  fireEvent.click(backdrop as Element);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("SearchPreview 다이얼로그", () => {
  test("바깥을 눌러도 닫히지 않는다", async () => {
    await openDialog();

    pressOutside();

    expect(screen.getByRole("dialog", { name: TITLE })).toBeInTheDocument();
  });

  test("검색 중에 바깥을 눌러도 닫히지 않는다", async () => {
    await startSearch();

    pressOutside();

    expect(screen.getByRole("dialog", { name: TITLE })).toBeInTheDocument();
  });

  test("검색 중에 Esc를 눌러도 닫히지 않는다", async () => {
    await startSearch();

    pressEscape();

    expect(screen.getByRole("dialog", { name: TITLE })).toBeInTheDocument();
  });

  test("검색 중이 아니면 Esc로 닫힌다", async () => {
    await openDialog();

    pressEscape();

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: TITLE }),
      ).not.toBeInTheDocument(),
    );
  });
});

describe("SearchPreview 긴 문구와 높이", () => {
  test("검색 실패의 긴 문구가 break-words 로 줄바꿈된다", async () => {
    const long = "e".repeat(200);
    vi.mocked(api.postSearchPreview).mockRejectedValue(new Error(long));
    await openDialog();

    fireEvent.click(screen.getByRole("button", { name: "검색" }));

    expect((await screen.findByRole("alert")).className).toContain(
      "break-words",
    );
  });

  test("입력 칸 격자는 좁은 화면에서 2열이고 sm 부터 4열이다", async () => {
    const dialog = await openDialog();

    const grid = dialog.querySelector('[class~="grid-cols-2"]');
    expect(grid?.className).toContain("sm:grid-cols-4");
    expect(grid?.querySelector('[class~="col-span-2"]')?.className).toContain(
      "sm:col-span-4",
    );
  });

  test("본문은 max-h-[50vh] 스크롤 칸에 있고 제목은 그 밖에 있다", async () => {
    const dialog = await openDialog();

    const body = dialog.querySelector('[class~="max-h-[50vh]"]');
    expect(body?.className).toContain("overflow-y-auto");
    expect(body?.contains(screen.getByRole("button", { name: "검색" }))).toBe(
      true,
    );
    expect(body?.contains(screen.getByText(TITLE))).toBe(false);
  });
});
