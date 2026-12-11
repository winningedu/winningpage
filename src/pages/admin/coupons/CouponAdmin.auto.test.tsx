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

test("발행 대상(필수)은 늘 하나가 골라져 있고 처음에는 신규 회원가입이다", async () => {
  await openAuto();
  const target = within(screen.getByRole("group", { name: "발행 대상(필수)" }));

  expect(
    target.getAllByRole("radio").map((r) => r.closest("label")?.textContent),
  ).toEqual(["신규 회원가입", "첫 주문 완료", "생일", "서비스 이용 30일 이후"]);
  expect(target.getByRole("radio", { name: "신규 회원가입" })).toBeChecked();
  // 나머지 조건은 저장할 칸이 아직 없어 고를 수 없다(CPN-03#3.3).
  for (const name of ["첫 주문 완료", "생일", "서비스 이용 30일 이후"]) {
    expect(target.getByRole("radio", { name })).toBeDisabled();
  }
});

function group(title: string) {
  const section = screen
    .getByRole("heading", { name: title })
    .closest("section");
  if (!section) throw new Error(`${title} 묶음이 없다`);
  return within(section);
}

test("운영 설정에 총 발행 수량 칸이 있고, 정해진 사용 시작일과 종료일 칸은 없다", async () => {
  await openAuto();

  expect(
    group("운영 설정").getByRole("textbox", { name: "총 발행 수량" }),
  ).toHaveAttribute("placeholder", "무제한");
  expect(screen.queryByLabelText("사용 시작일")).toBeNull();
  expect(screen.queryByLabelText("사용 종료일")).toBeNull();
});

test("사용 기한은 만료일 설정과 제한 없음 가운데 고르고 각 설명이 보인다", async () => {
  await openAuto();
  const expiry = within(screen.getByRole("group", { name: "사용 기한" }));

  expect(expiry.getAllByRole("radio")).toHaveLength(2);
  expect(
    expiry.getByRole("radio", { name: "만료일 설정" }),
  ).toHaveAccessibleDescription("쿠폰 발급일로부터 사용 기한을 설정해요");
  expect(
    expiry.getByRole("radio", { name: "제한 없음" }),
  ).toHaveAccessibleDescription(
    "사용 기한을 지정하지 않은 무기한 쿠폰을 생성해요",
  );
});

test("만료일 설정을 고르면 발급일부터 며칠인지 넣는 문장이 보인다", async () => {
  await openAuto();
  const expiry = within(screen.getByRole("group", { name: "사용 기한" }));
  const days = () => expiry.queryByRole("textbox", { name: "사용 기한 일수" });
  expect(days()).toBeNull();

  fireEvent.click(expiry.getByRole("radio", { name: "만료일 설정" }));
  expect(days()).toHaveAttribute("placeholder", "30");
  expect(days()?.parentElement).toHaveTextContent(
    /고객이 쿠폰을 발급받은 날부터.*일 후까지 사용 가능/,
  );
  fireEvent.change(days() as HTMLElement, { target: { value: "4a5" } });
  expect(days()).toHaveValue("45");

  fireEvent.click(expiry.getByRole("radio", { name: "제한 없음" }));
  expect(days()).toBeNull();
});

test("사용 횟수는 제한과 제한 없음 가운데 고르고, 제한을 고르면 횟수 문장이 보인다", async () => {
  await openAuto();
  const uses = within(screen.getByRole("group", { name: "사용 횟수" }));
  const count = () => uses.queryByRole("textbox", { name: "최대 사용 횟수" });
  expect(uses.getAllByRole("radio")).toHaveLength(2);
  expect(count()).toBeNull();

  fireEvent.click(uses.getByRole("radio", { name: "제한" }));
  expect(count()).toHaveAttribute("placeholder", "1");
  expect(count()?.parentElement).toHaveTextContent(
    /동일한 쿠폰을 최대.*회 까지 사용 가능/,
  );

  fireEvent.click(uses.getByRole("radio", { name: "제한 없음" }));
  expect(count()).toBeNull();
});

test.each([
  ["비율 할인", "만료일 설정", "제한"],
  ["금액 할인", "제한 없음", "제한 없음"],
])(
  "%s, 사용 기한 %s, 사용 횟수 %s 상태를 함께 고를 수 있다",
  async (benefit, expiryName, usesName) => {
    await openAuto();
    const expiry = within(screen.getByRole("group", { name: "사용 기한" }));
    const uses = within(screen.getByRole("group", { name: "사용 횟수" }));

    fireEvent.click(screen.getByRole("radio", { name: benefit }));
    fireEvent.click(expiry.getByRole("radio", { name: expiryName }));
    fireEvent.click(uses.getByRole("radio", { name: usesName }));

    expect(screen.getByRole("radio", { name: benefit })).toBeChecked();
    expect(expiry.getByRole("radio", { name: expiryName })).toBeChecked();
    expect(uses.getByRole("radio", { name: usesName })).toBeChecked();
  },
);
