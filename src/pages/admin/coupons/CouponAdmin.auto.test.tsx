// 자동발급 쿠폰 등록(CPN-03)과 수정(CPN-04#2) 화면.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import { callsTo, on, resetApi } from "@/pages/admin/coupons/fakeApi";
import { listBody, renderCoupons } from "@/pages/admin/coupons/testKit";

beforeEach(() => {
  resetApi();
  on("GET", "admin/coupons", listBody());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

test("자동발급 쿠폰을 고르면 등록 화면이 새 창으로 열리고 목록은 남는다", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const { router } = renderCoupons();
  fireEvent.click(await screen.findByRole("button", { name: "쿠폰 등록" }));
  const list = await screen.findByRole("dialog");
  fireEvent.click(within(list).getByRole("button", { name: "자동발급 쿠폰" }));
  expect(open).toHaveBeenCalledWith(
    "/admin/coupons/new/auto",
    "_blank",
    "noopener,noreferrer",
  );
  expect(router.state.location.pathname).toBe("/admin/coupons");
});

async function openAuto(path = "/admin/coupons/new/auto") {
  const view = renderCoupons(path);
  await screen.findByRole("heading", { name: "자동 발급 쿠폰 정보" });
  return view;
}

function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function setName(value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰명(필수)" }), {
    target: { value },
  });
}

test("등록 화면은 제목 아래 기본, 혜택, 운영 설정 묶음이 차례로 있다", async () => {
  await openAuto();

  expect(
    screen.getByRole("heading", { level: 1, name: "자동 발급 쿠폰 정보" }),
  ).toBeVisible();
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual(["기본 설정", "혜택 설정", "운영 설정"]);
});

test("쿠폰명 칸은 필수 표시와 안내 글자가 있고, 비우면 등록과 임시저장을 막는다", async () => {
  await openAuto();
  const name = screen.getByRole("textbox", { name: "쿠폰명(필수)" });
  expect(name).toHaveAttribute("placeholder", "쿠폰명을 작성해주세요");

  for (const button of ["등록", "임시저장"]) {
    press(button);
    expect(name).toHaveAccessibleDescription("쿠폰명 항목을 입력해주세요.");
  }
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("아래에 등록, 임시저장, 뒤로가기 버튼이 차례로 있다", async () => {
  await openAuto();

  const buttons = screen.getByRole("button", { name: "등록" }).parentElement;
  expect(Array.from(buttons?.children ?? [], (b) => b.textContent)).toEqual([
    "등록",
    "임시저장",
    "뒤로가기",
  ]);
});

test("뒤로가기는 입력한 값이 있으면 확인을 거치고 저장하지 않고 창을 닫는다", async () => {
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  await openAuto();
  setName("가입 축하 쿠폰");

  press("뒤로가기");
  await screen.findByRole("alertdialog");
  press("나가기");

  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});
