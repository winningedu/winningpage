// 목록 행은 일부 열만 담을 수 있다. 저장과 삭제는 GET /:key/:id 로 받은 전체 행을 쓴다.

import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const engine = vi.hoisted(() => ({
  fetchSectionList: vi.fn(),
  fetchSectionRow: vi.fn(),
  updateSectionRow: vi.fn(),
  updateSectionMeta: vi.fn(),
  deleteSectionRow: vi.fn(),
  removeUploads: vi.fn(),
}));

vi.mock("@/pages/admin/engine/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/engine/api")>()),
  ...engine,
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

vi.mock("@/pages/admin/shared/adminSession", () => ({
  getFreshSupabaseAccessTokenOrSignOut: async () => "token",
}));

import { Toaster } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import { renderSectionRoutes } from "@/pages/admin/engine/testRouter";
import { ConfirmAdminHost } from "@/pages/admin/shared/confirmAdmin";

function renderSection(section: string) {
  return renderSectionRoutes(section, `/admin/${section}`, {
    extras: (
      <>
        <Toaster />
        <ConfirmAdminHost />
      </>
    ),
  });
}

const LIST_ROW = { id: 3, university_name: "가나대학교" };
const FULL_ROW = {
  ...LIST_ROW,
  university_key: "gana",
  region: "서울",
  admission_year: 2027,
  memo: "원래 메모",
  is_active: false,
  detail_status: "재가공필요",
  official_source_url: "https://example.com/a",
};

const failure = () =>
  new ApiError({ status: 500, code: "INTERNAL_ERROR", detail: "서버 오류" });

const toastTitle = () => document.querySelector('[data-slot="toast-title"]');

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  engine.fetchSectionList.mockResolvedValue({ items: [LIST_ROW], total: 1 });
  engine.fetchSectionRow.mockResolvedValue(FULL_ROW);
});

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

async function openCell() {
  await screen.findByText("가나대학교");
  fireEvent.click(
    screen.getAllByRole("button", { name: /^(추가|수정)$/ })[0] as HTMLElement,
  );
}

async function openMeta() {
  await screen.findByText("가나대학교");
  fireEvent.click(screen.getByRole("button", { name: "메타 정보 수정" }));
}

async function saveEdited(dialog: HTMLElement) {
  // 바꾼 것이 없으면 저장하지 않으므로 내용을 한 칸 더해 수정 상태로 만든다.
  fireEvent.click(within(dialog).getByRole("button", { name: "+ 내용 추가" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
  // 공개 페이지 내용이 바뀐다는 확인창.
  const confirm = await screen.findByRole("alertdialog");
  fireEvent.click(within(confirm).getByRole("button", { name: "계속" }));
  await waitFor(() => expect(engine.updateSectionRow).toHaveBeenCalled());
}

describe("목록 셀 [수정]", () => {
  it("전체 행을 받아 저장해 다른 열을 바꾸지 않는다", async () => {
    engine.updateSectionRow.mockResolvedValue(FULL_ROW);
    renderSection("admissionGuidelines");
    await openCell();

    const dialog = await screen.findByRole("dialog");
    await saveEdited(dialog);

    const [, id, values] = engine.updateSectionRow.mock.calls[0] ?? [];
    expect(id).toBe(3);
    expect(values).toMatchObject({
      memo: "원래 메모",
      is_active: false,
      detail_status: "재가공필요",
    });
  });

  it("전체 행 조회가 실패하면 창을 열지 않고 알린다", async () => {
    engine.fetchSectionRow.mockRejectedValue(failure());
    renderSection("admissionGuidelines");
    await openCell();

    await waitFor(() => expect(toastTitle()).toHaveTextContent("조회 실패"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(engine.updateSectionRow).not.toHaveBeenCalled();
  });

  it("늦게 온 앞선 행의 응답이 마지막에 고른 행의 창을 덮지 않는다", async () => {
    const other = { id: 4, university_name: "나다대학교" };
    engine.fetchSectionList.mockResolvedValue({
      items: [LIST_ROW, other],
      total: 2,
    });
    const answer = new Map<number, () => void>();
    engine.fetchSectionRow.mockImplementation(
      (_key: string, id: number) =>
        new Promise((resolve) => {
          const row = id === 3 ? FULL_ROW : { ...FULL_ROW, ...other };
          answer.set(id, () => resolve(row));
        }),
    );
    renderSection("admissionGuidelines");
    for (const name of ["가나대학교", "나다대학교"]) {
      const tr = (await screen.findByText(name)).closest("tr") as HTMLElement;
      fireEvent.click(
        within(tr).getAllByRole("button", {
          name: /^(추가|수정)$/,
        })[0] as HTMLElement,
      );
    }

    await act(async () => answer.get(4)?.());
    await screen.findByRole("dialog");
    await act(async () => answer.get(3)?.());

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("나다대학교");
    await saveEdited(dialog);
    expect(engine.updateSectionRow.mock.calls[0]?.[1]).toBe(4);
  });
});

describe("메타 정보 수정 창", () => {
  it("전체 행을 받아 저장해 다른 열을 바꾸지 않는다", async () => {
    engine.updateSectionMeta.mockResolvedValue(FULL_ROW);
    renderSection("admissionGuidelines");
    await openMeta();

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));

    await waitFor(() => expect(engine.updateSectionMeta).toHaveBeenCalled());
    const [, id, values] = engine.updateSectionMeta.mock.calls[0] ?? [];
    expect(id).toBe(3);
    expect(values).toMatchObject({
      memo: "원래 메모",
      is_active: false,
      region: "서울",
    });
  });

  it("전체 행 조회가 실패하면 창을 열지 않고 알린다", async () => {
    engine.fetchSectionRow.mockRejectedValue(failure());
    renderSection("admissionGuidelines");
    await openMeta();

    await waitFor(() => expect(toastTitle()).toHaveTextContent("조회 실패"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(engine.updateSectionMeta).not.toHaveBeenCalled();
  });
});

describe("행 삭제", () => {
  const BANNERS = "https://x.supabase.co/storage/v1/object/public/banners/";
  const listed = { id: 7, title: "여름 팝업" };

  async function confirmDelete() {
    engine.fetchSectionList.mockResolvedValue({ items: [listed], total: 1 });
    renderSection("popups");
    await screen.findByText("여름 팝업");
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    const confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "삭제" }));
  }

  it("전체 행이 쓰던 배너 파일까지 지운다", async () => {
    engine.fetchSectionRow.mockResolvedValue({
      ...listed,
      image_url: `${BANNERS}admin/a.png`,
    });
    engine.deleteSectionRow.mockResolvedValue(undefined);
    engine.removeUploads.mockResolvedValue({ skipped: [] });
    await confirmDelete();

    await waitFor(() =>
      expect(engine.removeUploads).toHaveBeenCalledWith("popups", [
        "admin/a.png",
      ]),
    );
    expect(engine.deleteSectionRow).toHaveBeenCalledWith("popups", 7);
  });

  it("전체 행 조회가 실패하면 삭제를 요청하지 않고 알린다", async () => {
    engine.fetchSectionRow.mockRejectedValue(failure());
    await confirmDelete();

    await waitFor(() => expect(toastTitle()).toHaveTextContent("조회 실패"));
    expect(engine.deleteSectionRow).not.toHaveBeenCalled();
    expect(engine.removeUploads).not.toHaveBeenCalled();
  });

  const clickDelete = () =>
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

  it("전체 행을 받는 동안 다시 눌러도 확인창과 삭제 요청은 한 번이다", async () => {
    let answer = () => {};
    engine.fetchSectionRow.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(listed);
        }),
    );
    engine.deleteSectionRow.mockResolvedValue(undefined);
    await confirmDelete();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    await act(async () => clickDelete());
    expect(screen.queryByRole("alertdialog")).toBeNull();

    await act(async () => answer());
    expect(engine.deleteSectionRow).toHaveBeenCalledTimes(1);
  });

  it("취소하거나 조회가 실패한 뒤에는 다시 삭제할 수 있다", async () => {
    engine.fetchSectionRow.mockRejectedValueOnce(failure());
    engine.fetchSectionRow.mockResolvedValue(listed);
    engine.deleteSectionRow.mockResolvedValue(undefined);
    await confirmDelete();
    await waitFor(() => expect(toastTitle()).toHaveTextContent("조회 실패"));

    clickDelete();
    const second = await screen.findByRole("alertdialog");
    fireEvent.click(within(second).getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    clickDelete();
    const third = await screen.findByRole("alertdialog");
    fireEvent.click(within(third).getByRole("button", { name: "삭제" }));
    await waitFor(() =>
      expect(engine.deleteSectionRow).toHaveBeenCalledTimes(1),
    );
  });
});
