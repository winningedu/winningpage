// 카테고리 추가 대화상자(PRD-01-1). 기존 카테고리 설명 수정과 새 카테고리 추가, 검증과 오류를 확인한다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import {
  categories,
  listBody,
  renderProducts,
} from "@/pages/admin/products/testKit";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

const DIALOG_NAME = "카테고리 추가";

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "추가" }));
  return screen.findByRole("dialog", { name: DIALOG_NAME });
}

function choose(dialog: HTMLElement, value: string) {
  fireEvent.change(within(dialog).getByRole("combobox"), { target: { value } });
}

test("추가 버튼은 edit 권한에서만 보인다", async () => {
  renderProducts("/admin/products", false);
  await screen.findByText("성장설계 1개월");
  expect(screen.queryByRole("button", { name: "추가" })).toBeNull();
});

test("대화상자는 기존 카테고리 이름들 뒤에 새로입력하기 선택지를 두고 등록, 뒤로가기 버튼이 있다", async () => {
  renderProducts();
  const dialog = await openDialog();
  const options = within(dialog)
    .getAllByRole("option")
    .map((option) => option.textContent);
  expect(options.slice(1)).toEqual([
    ...categories.map((category) => category.name),
    "새로입력하기",
  ]);
  expect(within(dialog).getByText("카테고리(필수)")).toBeVisible();
  expect(within(dialog).getByText("설명 문구")).toBeVisible();
  expect(
    within(dialog).getByPlaceholderText(
      "카테고리에 대한 핵심 설명을 작성해주세요.",
    ),
  ).toBeVisible();
  expect(within(dialog).getByRole("button", { name: "등록" })).toBeVisible();
  expect(
    within(dialog).getByRole("button", { name: "뒤로가기" }),
  ).toBeVisible();
});

test("기존 카테고리를 고르면 설명 칸이 그 설명으로 채워지고 없으면 비어 있다", async () => {
  renderProducts();
  const dialog = await openDialog();
  const description = within(dialog).getByPlaceholderText(
    "카테고리에 대한 핵심 설명을 작성해주세요.",
  );
  choose(dialog, "growth");
  expect(description).toHaveValue("성장 설명");
  choose(dialog, "inquiry");
  expect(description).toHaveValue("");
});

test("기존 카테고리는 설명만 PATCH 로 보내고 성공하면 알림, 목록 재조회, 닫기를 한다", async () => {
  on("PATCH", "admin/products/categories/growth", {
    key: "growth",
    name: "성장설계",
    description: "새 설명",
  });
  renderProducts();
  const dialog = await openDialog();
  choose(dialog, "growth");
  fireEvent.change(
    within(dialog).getByPlaceholderText(
      "카테고리에 대한 핵심 설명을 작성해주세요.",
    ),
    { target: { value: "새 설명" } },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "등록" }));

  await waitFor(() =>
    expect(callsTo("PATCH", "admin/products/categories/growth")).toHaveLength(
      1,
    ),
  );
  expect(
    callsTo("PATCH", "admin/products/categories/growth")[0]?.options.json,
  ).toEqual({ description: "새 설명" });
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: DIALOG_NAME })).toBeNull(),
  );
  expect(await screen.findByText("저장 완료")).toBeVisible();
  await waitFor(() =>
    expect(callsTo("GET", "admin/products").length).toBeGreaterThanOrEqual(2),
  );
});

test("새로입력하기를 고르면 이름 칸이 나타나고 이름과 설명을 POST 로 보낸다", async () => {
  on("POST", "admin/products/categories", {
    key: "k2",
    name: "새 카테고리",
    description: "설명",
  });
  renderProducts();
  const dialog = await openDialog();
  choose(dialog, "__new__");
  const name = within(dialog).getByPlaceholderText(
    "새로운 카테고리명을 입력해주세요",
  );
  expect(name).toHaveAccessibleName("카테고리(필수)");
  fireEvent.change(name, { target: { value: "새 카테고리" } });
  fireEvent.change(
    within(dialog).getByPlaceholderText(
      "카테고리에 대한 핵심 설명을 작성해주세요.",
    ),
    { target: { value: "설명" } },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "등록" }));

  await waitFor(() =>
    expect(callsTo("POST", "admin/products/categories")).toHaveLength(1),
  );
  expect(callsTo("POST", "admin/products/categories")[0]?.options.json).toEqual(
    {
      name: "새 카테고리",
      description: "설명",
    },
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: DIALOG_NAME })).toBeNull(),
  );
});

test("아무것도 고르지 않고 등록하면 선택 칸에 안내가 붙고 요청하지 않는다", async () => {
  renderProducts();
  const dialog = await openDialog();
  fireEvent.click(within(dialog).getByRole("button", { name: "등록" }));

  const message = await within(dialog).findByText("카테고리를 선택해주세요");
  const select = within(dialog).getByRole("combobox");
  expect(select).toHaveAttribute("aria-invalid", "true");
  expect(select).toHaveAttribute("aria-describedby", message.id);
  expect(callsTo("POST", "admin/products/categories")).toHaveLength(0);
});

test("새 카테고리 이름이 비어 있으면 이름 칸에 안내가 붙는다", async () => {
  renderProducts();
  const dialog = await openDialog();
  choose(dialog, "__new__");
  fireEvent.click(within(dialog).getByRole("button", { name: "등록" }));

  const message = await within(dialog).findByText("카테고리명을 입력해주세요");
  const name = within(dialog).getByPlaceholderText(
    "새로운 카테고리명을 입력해주세요",
  );
  expect(name).toHaveAttribute("aria-invalid", "true");
  expect(name).toHaveAttribute("aria-describedby", message.id);
  expect(callsTo("POST", "admin/products/categories")).toHaveLength(0);
});

test("이름이 겹쳐 409 가 오면 이름 칸에 이미 있는 카테고리 안내를 붙이고 대화상자는 남는다", async () => {
  on("POST", "admin/products/categories", () => {
    throw new FakeApiError(409, "PRODUCT_CATEGORY_DUPLICATE");
  });
  renderProducts();
  const dialog = await openDialog();
  choose(dialog, "__new__");
  const name = within(dialog).getByPlaceholderText(
    "새로운 카테고리명을 입력해주세요",
  );
  fireEvent.change(name, { target: { value: "성장설계" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "등록" }));

  const message = await within(dialog).findByText("이미 있는 카테고리예요.");
  expect(name).toHaveAttribute("aria-invalid", "true");
  expect(name).toHaveAttribute("aria-describedby", message.id);
  expect(screen.getByRole("dialog", { name: DIALOG_NAME })).toBeVisible();
});

test("그 밖의 오류는 알림으로 알리고 대화상자는 남는다", async () => {
  on("PATCH", "admin/products/categories/growth", () => {
    throw new FakeApiError(500, "INTERNAL");
  });
  renderProducts();
  const dialog = await openDialog();
  choose(dialog, "growth");
  fireEvent.click(within(dialog).getByRole("button", { name: "등록" }));

  expect(
    (await screen.findAllByText("카테고리 저장 실패")).length,
  ).toBeGreaterThan(0);
  expect(screen.getByRole("dialog", { name: DIALOG_NAME })).toBeVisible();
});

test("뒤로가기는 저장하지 않고 닫는다", async () => {
  renderProducts();
  const dialog = await openDialog();
  choose(dialog, "growth");
  fireEvent.click(within(dialog).getByRole("button", { name: "뒤로가기" }));

  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: DIALOG_NAME })).toBeNull(),
  );
  expect(callsTo("PATCH", "admin/products/categories/growth")).toHaveLength(0);
});
