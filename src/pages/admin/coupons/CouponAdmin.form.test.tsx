// 쿠폰 등록 수정 화면. 주소로 바로 열리고, 저장과 오류 문구와 이탈 확인이 예전과 같다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/coupons/fakeApi";
import {
  couponRow,
  listBody,
  renderCoupons,
} from "@/pages/admin/coupons/testKit";

beforeEach(() => {
  resetApi();
  on("GET", "admin/coupons", listBody());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

async function openCreate() {
  const view = renderCoupons("/admin/coupons/new");
  await screen.findByText("쿠폰 키");
  return view;
}

function toastTexts() {
  return {
    title: document.querySelector('[data-slot="toast-title"]')?.textContent,
    description: document.querySelector('[data-slot="toast-description"]')
      ?.textContent,
  };
}

// 조건형 쿠폰 최소 입력: 쿠폰 키, 이름, 할인 금액, 사용 기한 무제한
function fillRequired() {
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰 키" }), {
    target: { value: "new-slug" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰 이름" }), {
    target: { value: "새 쿠폰" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 금액" }), {
    target: { value: "2000" },
  });
  fireEvent.click(screen.getByRole("radio", { name: "사용 기한 무제한" }));
}

test("이름 없던 체크박스와 입력에 한국어 이름이 있다", async () => {
  await openCreate();

  expect(
    screen.getByRole("checkbox", { name: "가입 시 자동 발급" }),
  ).toBeVisible();
  expect(screen.getByRole("textbox", { name: "쿠폰 이름" })).toBeVisible();
  expect(screen.getByRole("textbox", { name: "고객 입력 코드" })).toBeVisible();
  expect(screen.getByRole("spinbutton", { name: "할인 금액" })).toBeVisible();
  expect(
    screen.getByRole("spinbutton", { name: "최소 주문 금액" }),
  ).toBeVisible();
  expect(
    screen.getByRole("combobox", { name: "소속(단체 쿠폰)" }),
  ).toBeVisible();
});

test("혜택 종류는 비율 할인과 금액 할인이고 처음에는 금액 할인 칸이 보인다", async () => {
  await openCreate();
  const rate = screen.getByRole("radio", { name: "비율 할인" });
  const amount = screen.getByRole("radio", { name: "금액 할인" });
  expect(amount).toBeChecked();
  expect(rate).not.toBeChecked();
  expect(
    screen.getByText("설정한 비율만큼 할인하는 혜택을 제공해요"),
  ).toBeVisible();
  expect(
    screen.getByText("설정한 금액만큼 할인하는 혜택을 제공해요"),
  ).toBeVisible();
  expect(screen.getByRole("spinbutton", { name: "할인 금액" })).toBeVisible();
  expect(screen.queryByRole("spinbutton", { name: "할인 비율" })).toBeNull();
  expect(
    screen.queryByRole("spinbutton", { name: "최대 할인 금액" }),
  ).toBeNull();

  fireEvent.click(rate);
  expect(screen.getByRole("spinbutton", { name: "할인 비율" })).toBeVisible();
  expect(
    screen.getByRole("spinbutton", { name: "최대 할인 금액" }),
  ).toBeVisible();
  expect(screen.queryByRole("spinbutton", { name: "할인 금액" })).toBeNull();
});

test("비율 할인 저장은 할인 금액 없이 비율과 최대 할인 금액을 보내고 비운 최대 할인 금액은 null 이다", async () => {
  on("POST", "admin/coupons", couponRow);
  const { router } = await openCreate();
  fillRequired();
  fireEvent.click(screen.getByRole("radio", { name: "비율 할인" }));
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 비율" }), {
    target: { value: "10" },
  });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    discount_type: "rate",
    discount_amount: null,
    discount_rate: 10,
    max_discount_amount: null,
  });
});

test("최대 할인 금액을 넣으면 그 값을 보낸다", async () => {
  on("POST", "admin/coupons", couponRow);
  const { router } = await openCreate();
  fillRequired();
  fireEvent.click(screen.getByRole("radio", { name: "비율 할인" }));
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 비율" }), {
    target: { value: "10" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: "최대 할인 금액" }), {
    target: { value: "15000" },
  });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    discount_rate: 10,
    max_discount_amount: 15000,
  });
});

test.each([
  ["할인 비율 0", "할인 비율", "0"],
  ["할인 비율 100", "할인 비율", "100"],
  ["빈 할인 비율", "할인 비율", ""],
  ["최대 할인 금액 0", "최대 할인 금액", "0"],
])("%s 이면 저장을 막는다", async (_label, field, value) => {
  await openCreate();
  fillRequired();
  fireEvent.click(screen.getByRole("radio", { name: "비율 할인" }));
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 비율" }), {
    target: { value: "10" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: field }), {
    target: { value },
  });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() =>
    expect(toastTexts().title).toBe(`${field} 항목을 입력해주세요.`),
  );
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("비율 할인 쿠폰을 수정으로 열면 비율과 최대 할인 금액을 채운다", async () => {
  on("GET", "admin/coupons/c1", {
    ...couponRow,
    discount_type: "rate",
    discount_amount: null,
    discount_rate: 15,
    max_discount_amount: 20000,
  });
  renderCoupons("/admin/coupons/c1/edit");
  expect(
    await screen.findByRole("spinbutton", { name: "할인 비율" }),
  ).toHaveValue(15);
  expect(screen.getByRole("radio", { name: "비율 할인" })).toBeChecked();
  expect(
    screen.getByRole("spinbutton", { name: "최대 할인 금액" }),
  ).toHaveValue(20000);
});

test("할인 금액 입력은 숫자만 남기고 문자열로 유지한다", async () => {
  await openCreate();
  const input = screen.getByRole("spinbutton", { name: "할인 금액" });

  fireEvent.change(input, { target: { value: "1200" } });
  expect(input).toHaveValue(1200);
  expect(screen.getByText("1,200원")).toBeVisible();
});

test("등록 폼의 총 발행 수량은 비우면 한도 없이 저장한다", async () => {
  on("POST", "admin/coupons", couponRow);
  const { router } = await openCreate();
  fillRequired();

  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    max_redemptions: null,
  });
});

test.each(["0", "1.5"])(
  "등록 폼의 총 발행 수량이 %s 이면 저장을 막고 그 칸을 알린다",
  async (value) => {
    await openCreate();
    fillRequired();
    fireEvent.change(screen.getByRole("textbox", { name: "총 발행 수량" }), {
      target: { value },
    });

    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(document.body).toHaveTextContent(
        "총 발행 수량은 1 이상의 정수만 넣어 주세요.",
      ),
    );
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

test("소속 선택지는 목록 응답의 tenants 로 채운다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({ tenants: [{ id: "t1", name: "윈 학원" }] }),
  );
  await openCreate();
  expect(await screen.findByRole("option", { name: "윈 학원" })).toBeVisible();
});

test("수정 주소를 새로고침해도 쿠폰을 id 로 받아 폼을 채운다", async () => {
  on("GET", "admin/coupons/c1", {
    ...couponRow,
    title: "서버에서 받은 이름",
  });
  renderCoupons("/admin/coupons/c1/edit");

  expect(await screen.findByDisplayValue("서버에서 받은 이름")).toBeVisible();
  expect(screen.getByDisplayValue("gift-1")).toBeVisible();
  expect(callsTo("GET", "admin/coupons/c1")).toHaveLength(1);
});

test("등록 저장은 payload 를 POST 하고 목록으로 돌아온다", async () => {
  on("POST", "admin/coupons", couponRow);
  const { router } = await openCreate();
  fillRequired();
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toEqual({
    slug: "new-slug",
    scope_type: "all",
    scope_category_keys: [],
    scope_product_ids: [],
    excluded_product_ids: [],
    code: null,
    tenant_id: null,
    title: "새 쿠폰",
    discount_type: "amount",
    discount_amount: 2000,
    discount_rate: null,
    max_discount_amount: null,
    min_amount: 0,
    is_active: true,
    stackable: false,
    grant_type: "auto",
    grant_on_signup: false,
    valid_from: null,
    valid_until: null,
    max_uses_per_user: null,
    max_redemptions: null,
  });
  expect(toastTexts().title).toBe("저장 완료");
  // 저장 뒤 목록을 다시 받는다
  await waitFor(() =>
    expect(callsTo("GET", "admin/coupons").length).toBeGreaterThan(1),
  );
});

test("사용 시작일은 날짜만 고르고 넣으면 날짜로 보낸다", async () => {
  on("POST", "admin/coupons", couponRow);
  const { router } = await openCreate();
  fillRequired();
  const start = screen.getByLabelText("사용 시작일");
  expect(start).toHaveAttribute("type", "date");
  fireEvent.change(start, { target: { value: "2026-09-01" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    valid_from: "2026-09-01",
  });
});

test("수정 화면은 저장된 사용 시작일을 채운다", async () => {
  on("GET", "admin/coupons/c1", { ...couponRow, valid_from: "2026-09-01" });
  renderCoupons("/admin/coupons/c1/edit");
  expect(await screen.findByLabelText("사용 시작일")).toHaveValue("2026-09-01");
});

test("사용 시작일이 사용 기한보다 늦으면 저장 전에 막는다", async () => {
  on("POST", "admin/coupons", couponRow);
  await openCreate();
  fillRequired();
  fireEvent.click(screen.getByRole("radio", { name: "사용 기한 값 지정" }));
  fireEvent.change(screen.getByLabelText("사용 기한"), {
    target: { value: "2026-09-30" },
  });
  fireEvent.change(screen.getByLabelText("사용 시작일"), {
    target: { value: "2026-10-01" },
  });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() =>
    expect(toastTexts().title).toBe(
      "사용 시작일은 사용 기한보다 늦을 수 없습니다.",
    ),
  );
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("저장에 성공하면 방금 저장한 쿠폰 키가 중복 안내로 한 번도 보이지 않는다", async () => {
  // 저장 뒤 목록 재조회에는 방금 만든 쿠폰이 들어 있다.
  let saved = false;
  on("POST", "admin/coupons", () => {
    saved = true;
    return couponRow;
  });
  on("GET", "admin/coupons", () =>
    saved
      ? listBody({ items: [{ ...couponRow, slug: "new-slug" }] })
      : listBody(),
  );
  const { router } = await openCreate();
  fillRequired();

  let flashed = false;
  const observer = new MutationObserver(() => {
    if (document.body.textContent?.includes("이미 사용 중인 쿠폰 키입니다."))
      flashed = true;
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  await screen.findByRole("region", { name: "쿠폰 목록" });
  observer.disconnect();

  expect(flashed).toBe(false);
});

test("수정 쿠폰을 기다리는 동안 폼 스켈레톤을 보이고 오면 폼으로 바뀐다", async () => {
  let release: () => void = () => {};
  on("GET", "admin/coupons/c1", async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return { ...couponRow, title: "서버에서 받은 이름" };
  });
  renderCoupons("/admin/coupons/c1/edit");

  expect(
    await screen.findByRole("status", {
      name: "쿠폰 정보를 불러오는 중입니다.",
    }),
  ).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "쿠폰 이름" })).toBeNull();

  release();
  expect(await screen.findByDisplayValue("서버에서 받은 이름")).toBeVisible();
  expect(
    screen.queryByRole("status", { name: "쿠폰 정보를 불러오는 중입니다." }),
  ).toBeNull();
});

// 쿠폰은 다른 쿠폰과 함께 쓰지 못한다(CPN-02#6).
test("함께 사용으로 저장돼 있던 쿠폰의 수정 화면도 고를 칸이 없고 단독 사용으로 저장한다", async () => {
  on("GET", "admin/coupons/c1", { ...couponRow, stackable: true });
  on("PATCH", "admin/coupons/c1", couponRow);
  renderCoupons("/admin/coupons/c1/edit");
  await screen.findByLabelText("사용 시작일");
  expect(screen.queryByRole("checkbox", { name: "중복 사용" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() =>
    expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(1),
  );
  expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject({
    stackable: false,
  });
});

test("CPN-03#7.7 가입 쿠폰 화면에는 종료일 날짜 칸이 없고 저장할 때 종료일을 비운다", async () => {
  on("GET", "admin/coupons/c1", {
    ...couponRow,
    grant_type: "granted",
    grant_on_signup: true,
    max_uses_per_user: 1,
    valid_until: "2026-09-30",
  });
  on("PATCH", "admin/coupons/c1", couponRow);
  renderCoupons("/admin/coupons/c1/edit");
  await screen.findByRole("textbox", { name: "쿠폰 이름" });
  expect(screen.queryByRole("radio", { name: "사용 기한 무제한" })).toBeNull();
  expect(screen.queryByText("사용 기한")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() =>
    expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(1),
  );
  expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject({
    grant_on_signup: true,
    valid_until: null,
  });
});

test("수정 저장은 id 를 경로로 PATCH 한다", async () => {
  on("GET", "admin/coupons/c1", couponRow);
  on("PATCH", "admin/coupons/c1", couponRow);
  const { router } = renderCoupons("/admin/coupons/c1/edit");
  const title = await screen.findByRole("textbox", { name: "쿠폰 이름" });
  fireEvent.change(title, { target: { value: "바뀐 이름" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  const patch = callsTo("PATCH", "admin/coupons/c1")[0];
  expect(patch).toBeDefined();
  expect(patch?.options.json).toMatchObject({
    title: "바뀐 이름",
    slug: "gift-1",
  });
});

test("저장 오류 코드는 예전 문구로 보인다", async () => {
  const CHECK =
    "할인 비율, 할인 금액, 최대 할인 금액, 최소 주문 금액을 확인해 주세요. 할인 비율은 1부터 99까지, 할인 금액과 최대 할인 금액은 1원 이상, 최소 주문 금액은 0원 이상이어야 합니다.";
  const CAP =
    "배포 방식과 1인당 사용 횟수가 맞지 않습니다. 발급형은 1인당 사용 횟수가 1이어야 하고, 조건형은 무제한이어야 합니다.";
  const cases: [string, number, string][] = [
    ["COUPON_CHECK_FAILED", 422, CHECK],
    ["COUPON_CAP_MISMATCH", 422, CAP],
    ["COUPON_DUPLICATE", 409, "알 수 없는 오류가 발생했습니다."],
  ];
  for (const [code, status, text] of cases) {
    toast.close();
    resetApi();
    on("GET", "admin/coupons", listBody());
    on("POST", "admin/coupons", () => {
      throw new FakeApiError(status, code);
    });
    const view = await openCreate();
    fillRequired();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(toastTexts().title).toBe("등록 실패"));
    expect(toastTexts().description).toBe(text);
    // 실패하면 폼에 머문다
    expect(screen.getByRole("textbox", { name: "쿠폰 키" })).toHaveValue(
      "new-slug",
    );
    view.unmount();
  }
});

test("수정 저장이 실패하면 제목은 수정 실패다", async () => {
  on("GET", "admin/coupons/c1", couponRow);
  on("PATCH", "admin/coupons/c1", () => {
    throw new FakeApiError(409, "COUPON_DUPLICATE");
  });
  renderCoupons("/admin/coupons/c1/edit");
  const title = await screen.findByRole("textbox", { name: "쿠폰 이름" });
  fireEvent.change(title, { target: { value: "x" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() => expect(toastTexts().title).toBe("수정 실패"));
});

test("목록의 쿠폰 키와 겹치면 저장 전에 막는다", async () => {
  on("POST", "admin/coupons", couponRow);
  await openCreate();
  await screen.findByRole("textbox", { name: "쿠폰 키" });
  fillRequired();
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰 키" }), {
    target: { value: "gift-1" },
  });
  await screen.findByText("이미 사용 중인 쿠폰 키입니다.");
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  await waitFor(() =>
    expect(toastTexts().title).toBe("이미 사용 중인 쿠폰 키입니다."),
  );
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

// 목록의 "쿠폰 등록"을 눌러 종류 목록을 연다.
async function openTypeList() {
  fireEvent.click(await screen.findByRole("button", { name: "쿠폰 등록" }));
  return screen.findByRole("dialog");
}

test("쿠폰 등록은 펼침 표시가 있고 누르면 세 종류를 순서대로 고르게 한다", async () => {
  renderCoupons("/admin/coupons");
  const trigger = await screen.findByRole("button", { name: "쿠폰 등록" });
  expect(trigger).toHaveAttribute("aria-expanded", "false");

  const list = await openTypeList();
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(
    within(list)
      .getAllByRole("button")
      .map((item) => item.textContent),
  ).toEqual(["지정 발행 쿠폰", "자동발급 쿠폰", "코드 발행 쿠폰"]);
});

test("지정 발행 쿠폰을 고르면 등록 화면이 새 창으로 열리고 목록은 남는다", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const { router } = renderCoupons("/admin/coupons");
  const list = await openTypeList();

  fireEvent.click(within(list).getByRole("button", { name: "지정 발행 쿠폰" }));
  expect(open).toHaveBeenCalledWith(
    "/admin/coupons/new/designated",
    "_blank",
    "noopener,noreferrer",
  );
  expect(router.state.location.pathname).toBe("/admin/coupons");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

async function openDesignated(path = "/admin/coupons/new/designated") {
  const view = renderCoupons(path);
  await screen.findByRole("heading", { name: "지정 발행 쿠폰 정보" });
  return view;
}

test("지정 발행 쿠폰 화면은 제목 아래 기본, 혜택, 운영 설정 묶음이 차례로 있다", async () => {
  await openDesignated();

  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual(["기본 설정", "혜택 설정", "운영 설정"]);
});

function group(title: string) {
  const section = screen
    .getByRole("heading", { name: title })
    .closest("section");
  if (!section) throw new Error(`${title} 묶음이 없다`);
  return within(section);
}

test("기본 설정에 필수 표시가 있는 쿠폰명 칸이 있고 안내 글자가 보인다", async () => {
  await openDesignated();

  const name = group("기본 설정").getByRole("textbox", {
    name: "쿠폰명(필수)",
  });
  expect(name).toHaveAttribute("placeholder", "쿠폰명을 작성해주세요");
  fireEvent.change(name, { target: { value: "봄맞이 쿠폰" } });
  expect(name).toHaveValue("봄맞이 쿠폰");
});

test("혜택 종류는 고른 선택 카드만 펼쳐 아래 입력칸을 보인다", async () => {
  await openDesignated();
  const benefit = group("혜택 설정");
  const field = (name: string) => benefit.queryByRole("spinbutton", { name });
  expect(
    benefit.getByText("설정한 비율만큼 할인하는 혜택을 제공해요"),
  ).toBeVisible();

  fireEvent.click(benefit.getByRole("radio", { name: "비율 할인" }));
  expect(field("할인 비율")).toHaveAttribute("placeholder", "0");
  expect(field("최대 할인 금액")).toBeVisible();
  expect(field("할인 금액")).toBeNull();

  fireEvent.click(benefit.getByRole("radio", { name: "금액 할인" }));
  expect(field("할인 금액")).toHaveAttribute("placeholder", "0");
  expect(field("할인 비율")).toBeNull();
  expect(field("최대 할인 금액")).toBeNull();
});

// "서비스 제공"의 칸은 정해지지 않아(CPN-Q18) 고를 수만 있고 저장하지 않는다.
test("지정 발행 혜택 종류는 비율 할인, 금액 할인, 서비스 제공 셋이고 서비스 제공은 저장하지 않는다", async () => {
  await openDesignated();
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰명(필수)" }), {
    target: { value: "학습진단 1회 쿠폰" },
  });
  const benefit = group("혜택 설정");
  for (const name of ["비율 할인", "금액 할인", "서비스 제공"])
    expect(benefit.getByRole("radio", { name })).toBeEnabled();

  fireEvent.click(benefit.getByRole("radio", { name: "서비스 제공" }));
  expect(benefit.queryByRole("spinbutton", { name: "할인 금액" })).toBeNull();
  expect(benefit.queryByRole("spinbutton", { name: "할인 비율" })).toBeNull();

  for (const name of ["등록", "임시저장"]) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(benefit.getByText("아직 저장할 수 없는 설정이에요.")).toBeVisible();
  }
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

// 쿠폰은 다른 쿠폰과 함께 쓰지 못한다(CPN-02#6).
test("지정 발행 등록은 단독 사용이 골라져 있고 함께 사용은 고를 수 없다", async () => {
  await openDesignated();
  const benefit = group("혜택 설정");
  const alone = benefit.getByRole("radio", { name: "단독으로만 사용 가능" });
  const together = benefit.getByRole("radio", {
    name: "다른 쿠폰과 함께 사용 가능",
  });

  expect(alone).toBeChecked();
  expect(together).toBeDisabled();
  fireEvent.click(together);
  expect(alone).toBeChecked();
  expect(together).not.toBeChecked();
});

test("혜택 설정에 단위와 자리 표시 값이 있는 최소 주문 금액 줄이 있다", async () => {
  await openDesignated();
  const benefit = group("혜택 설정");

  for (const kind of ["비율 할인", "금액 할인"]) {
    fireEvent.click(benefit.getByRole("radio", { name: kind }));
    const min = benefit.getByRole("spinbutton", { name: "최소 주문 금액" });
    expect(min).toHaveAttribute("placeholder", "0");
    expect(min.parentElement).toHaveTextContent("원");
  }
});

test("운영 설정은 날짜로 고르는 사용 시작일과 종료일, 비우면 무제한인 총 발행 수량이 있다", async () => {
  await openDesignated();
  const operation = group("운영 설정");

  for (const label of ["사용 시작일", "사용 종료일"]) {
    expect(operation.getByLabelText(label)).toHaveAttribute("type", "date");
  }
  expect(
    operation.getByRole("textbox", { name: "총 발행 수량" }),
  ).toHaveAttribute("placeholder", "무제한");
});

async function fillDesignated() {
  const view = await openDesignated();
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰명(필수)" }), {
    target: { value: "봄맞이 쿠폰" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 금액" }), {
    target: { value: "2000" },
  });
  return view;
}

function setField(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

const DESIGNATED_BODY = {
  slug: expect.stringMatching(/.+/),
  code: null,
  tenant_id: null,
  title: "봄맞이 쿠폰",
  discount_type: "amount",
  discount_amount: 2000,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 0,
  stackable: false,
  grant_type: "granted",
  grant_on_signup: false,
  valid_from: null,
  valid_until: null,
  max_uses_per_user: 1,
  max_redemptions: null,
  scope_type: "all",
  scope_category_keys: [],
  scope_product_ids: [],
  excluded_product_ids: [],
  // 발행 대상의 처음 값은 전체 고객이다(CPN-02#3.2).
  target_type: "all",
  target_tenant_ids: null,
  target_customer_id: null,
};

test("등록은 지정 발행 쿠폰을 등록 상태로 만든다", async () => {
  on("POST", "admin/coupons", couponRow);
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  await fillDesignated();

  press("등록");

  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toEqual({
    ...DESIGNATED_BODY,
    is_active: true,
    is_draft: false,
  });
  expect(toastTexts().title).toBe("저장 완료");
});

test("임시저장은 지정 발행 쿠폰을 꺼 둔 임시저장 상태로 만든다", async () => {
  on("POST", "admin/coupons", { ...couponRow, is_draft: true });
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  await fillDesignated();

  press("임시저장");

  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toEqual({
    ...DESIGNATED_BODY,
    is_active: false,
    is_draft: true,
  });
});

test.each(["등록", "임시저장"])(
  "필수 칸이 비면 %s 하지 않고 빈 칸을 짚어 글로 알린다",
  async (button) => {
    await openDesignated();

    press(button);

    expect(
      screen.getByRole("textbox", { name: "쿠폰명(필수)" }),
    ).toHaveAccessibleDescription("쿠폰명 항목을 입력해주세요.");
    const amount = screen.getByRole("spinbutton", { name: "할인 금액" });
    expect(amount).toHaveAttribute("aria-invalid", "true");
    expect(amount).toHaveAccessibleDescription(
      "할인 금액 항목을 입력해주세요.",
    );
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

test("사용 시작일이 종료일보다 늦으면 종료일 칸을 짚어 알리고 등록을 막는다", async () => {
  await fillDesignated();
  setField("사용 시작일", "2026-12-02");
  setField("사용 종료일", "2026-12-01");

  press("등록");

  expect(screen.getByLabelText("사용 종료일")).toHaveAccessibleDescription(
    "종료일은 시작일과 같거나 뒤여야 해요",
  );
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test.each(["0", "1.5", "-3", "1e", "열"])(
  "총 발행 수량이 %s 이면 그 칸을 짚어 알리고 등록을 막는다",
  async (value) => {
    await fillDesignated();
    setField("총 발행 수량", value);

    press("등록");

    expect(screen.getByLabelText("총 발행 수량")).toHaveAccessibleDescription(
      "총 발행 수량은 1 이상의 정수만 넣어 주세요.",
    );
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

test("총 발행 수량에 1 이상의 정수를 넣으면 그 값을 보낸다", async () => {
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  await fillDesignated();
  setField("총 발행 수량", "100");

  press("등록");

  await waitFor(() =>
    expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
      max_redemptions: 100,
    }),
  );
});

test.each([
  ["금액 할인", "할인 금액", "0", "할인 금액은 1원 이상이어야 해요."],
  ["비율 할인", "할인 비율", "100", "할인 비율은 1부터 99까지 넣어 주세요."],
  ["비율 할인", "최대 할인 금액", "0", "최대 할인 금액은 1원 이상이어야 해요."],
])(
  "%s의 %s 이 %s 이면 그 칸을 짚어 알리고 등록을 막는다",
  async (kind, label, value, text) => {
    await fillDesignated();
    fireEvent.click(screen.getByRole("radio", { name: kind }));
    if (label === "최대 할인 금액") setField("할인 비율", "10");
    setField(label, value);

    press("등록");

    expect(
      screen.getByRole("spinbutton", { name: label }),
    ).toHaveAccessibleDescription(text);
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

function dialogTitle() {
  return screen.queryByRole("alertdialog")?.textContent ?? null;
}

function mockClose() {
  const prompts: boolean[] = [];
  const close = vi.spyOn(window, "close").mockImplementation(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    prompts.push(event.defaultPrevented);
  });
  return { close, prompts };
}

test("아래에 등록, 임시저장, 뒤로가기 버튼이 차례로 있다", async () => {
  await openDesignated();

  const buttons = screen.getByRole("button", { name: "등록" }).parentElement;
  expect(Array.from(buttons?.children ?? [], (b) => b.textContent)).toEqual([
    "등록",
    "임시저장",
    "뒤로가기",
  ]);
});

test("아무것도 넣지 않았으면 뒤로가기는 확인 창 없이 바로 닫는다", async () => {
  const { close } = mockClose();
  await openDesignated();

  press("뒤로가기");

  expect(close).toHaveBeenCalled();
  expect(dialogTitle()).toBeNull();
});

test("입력한 값이 있으면 뒤로가기는 확인 창을 거치고, 저장하지 않고 닫는다", async () => {
  const { close, prompts } = mockClose();
  const { router } = await fillDesignated();

  press("뒤로가기");
  await waitFor(() =>
    expect(dialogTitle()).toContain("저장하지 않은 변경이 있어요"),
  );
  press("계속 수정");
  await waitFor(() => expect(dialogTitle()).toBeNull());
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText("쿠폰명(필수)")).toHaveValue("봄맞이 쿠폰");

  press("뒤로가기");
  await waitFor(() => expect(dialogTitle()).not.toBeNull());
  press("나가기");

  // 브라우저가 창을 닫지 못하면 목록으로 가고, 확인 창을 한 번 더 띄우지 않는다.
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(close).toHaveBeenCalledTimes(1);
  expect(prompts).toEqual([false]);
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("저장한 뒤 창을 닫을 때는 브라우저 확인 창을 띄우지 않는다", async () => {
  on("POST", "admin/coupons", couponRow);
  const { close, prompts } = mockClose();
  const { router } = await fillDesignated();

  press("등록");

  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(prompts).toEqual([false]);
  expect(router.state.location.pathname).toBe("/admin/coupons");
});

const draftRow = {
  ...couponRow,
  title: "회원가입 감사 쿠폰",
  discount_amount: 3000,
  min_amount: 40000,
  valid_from: "2026-12-01",
  valid_until: "2026-12-31",
  max_redemptions: 100,
  is_active: false,
  is_draft: true,
  // 발행 대상은 필수라서 등록하거나 임시저장하려면 저장된 대상이 있다(CPN-02#10).
  target_type: "all",
};

async function openDesignatedEdit(row: Record<string, unknown> = draftRow) {
  on("GET", "admin/coupons/c1", row);
  const view = renderCoupons("/admin/coupons/c1/designated");
  await screen.findByDisplayValue("회원가입 감사 쿠폰");
  return view;
}

test("임시저장한 지정 발행 쿠폰의 수정 화면은 같은 묶음 셋에 저장된 값을 채워 연다", async () => {
  await openDesignatedEdit();

  expect(
    screen.getByRole("heading", { level: 1, name: "지정 발행 쿠폰 정보" }),
  ).toBeInTheDocument();
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual(["기본 설정", "혜택 설정", "운영 설정"]);
  expect(screen.getByRole("radio", { name: "금액 할인" })).toBeChecked();
  expect(screen.getByRole("spinbutton", { name: "할인 금액" })).toHaveValue(
    3000,
  );
  expect(
    screen.getByRole("spinbutton", { name: "최소 주문 금액" }),
  ).toHaveValue(40000);
  expect(screen.getByLabelText("사용 시작일")).toHaveValue("2026-12-01");
  expect(screen.getByLabelText("사용 종료일")).toHaveValue("2026-12-31");
  expect(screen.getByRole("textbox", { name: "총 발행 수량" })).toHaveValue(
    "100",
  );
});

test.each([
  ["등록", false],
  ["임시저장", true],
])(
  "수정 화면의 %s 은 그 쿠폰을 고친다(is_draft %s)",
  async (button, isDraft) => {
    on("PATCH", "admin/coupons/c1", couponRow);
    vi.spyOn(window, "close").mockImplementation(() => {});
    await openDesignatedEdit();

    press(button);

    await waitFor(() =>
      expect(
        callsTo("PATCH", "admin/coupons/c1")[0]?.options.json,
      ).toMatchObject({
        slug: "gift-1",
        title: "회원가입 감사 쿠폰",
        discount_amount: 3000,
        min_amount: 40000,
        valid_until: "2026-12-31",
        max_redemptions: 100,
        is_draft: isDraft,
        is_active: !isDraft,
      }),
    );
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

test("고치지 않은 수정 화면의 뒤로가기는 묻지 않고 닫는다", async () => {
  const { close } = mockClose();
  await openDesignatedEdit();

  press("뒤로가기");

  expect(close).toHaveBeenCalled();
  expect(dialogTitle()).toBeNull();
});

test.each([
  ["임시저장 중이 아닌", { ...draftRow, is_draft: false, is_active: true }],
  ["없는", undefined],
])("%s 쿠폰의 수정 화면 주소는 목록으로 보낸다", async (_label, row) => {
  on("GET", "admin/coupons/c1", () => {
    if (row === undefined) throw new Error("not found");
    return row;
  });
  const { router } = renderCoupons("/admin/coupons/c1/designated");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
});

test.each([
  ["지정 발행", {}, true],
  ["자동발급", { grant_type: "auto" }, false],
  ["코드 발행", { code: "WIN-AAAA-BBBB" }, false],
])(
  "임시저장 중인 %s 쿠폰의 수정은 그 종류의 화면을 연다",
  async (_kind, over, opensWindow) => {
    on("GET", "admin/coupons", listBody({ items: [{ ...draftRow, ...over }] }));
    on("GET", "admin/coupons/c1", { ...draftRow, ...over });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const { router } = renderCoupons();
    await screen.findByText("회원가입 감사 쿠폰");

    press("수정");

    if (opensWindow) {
      expect(open).toHaveBeenCalledWith(
        "/admin/coupons/c1/designated",
        "_blank",
        "noopener,noreferrer",
      );
      expect(router.state.location.pathname).toBe("/admin/coupons");
    } else {
      expect(open).not.toHaveBeenCalled();
      expect(router.state.location.pathname).toBe("/admin/coupons/c1/edit");
    }
  },
);

test("CPN-01#4.5 CPN-05#1.1 코드 발행 쿠폰을 고르면 코드 발행 쿠폰 등록을 새 창으로 연다", async () => {
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  const { router } = renderCoupons("/admin/coupons");
  const list = await openTypeList();

  fireEvent.click(within(list).getByRole("button", { name: "코드 발행 쿠폰" }));
  expect(open).toHaveBeenCalledWith(
    "/admin/coupons/new/code",
    "_blank",
    "noopener,noreferrer",
  );
  expect(router.state.location.pathname).toBe("/admin/coupons");
});

test("CPN-05#1.3 CPN-05#1.4 CPN-05#1.5 CPN-05#2.4 코드 발행 쿠폰 등록 화면은 코드 모양 둘 중 하나를 고르게 하고 총 발행 수량과 유효기간 칸을 둔다", async () => {
  renderCoupons("/admin/coupons/new/code");

  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: "코드 발행 쿠폰 정보",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual(["기본 설정", "혜택 설정", "운영 설정"]);
  const shapes = screen.getByRole("group", { name: "코드 모양(필수)" });
  expect(within(shapes).getAllByRole("radio")).toHaveLength(2);
  expect(
    within(shapes).getByRole("radio", { name: "무작위 코드" }),
  ).not.toBeChecked();
  expect(
    within(shapes).getByRole("radio", { name: "기관 공용 코드" }),
  ).not.toBeChecked();
  expect(screen.queryByRole("group", { name: "발행 대상(필수)" })).toBeNull();
  expect(
    screen.getByRole("textbox", { name: "총 발행 수량" }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("사용 시작일")).toBeInTheDocument();
  expect(screen.getByLabelText("사용 종료일")).toBeInTheDocument();
});

async function openCodeCoupon() {
  renderCoupons("/admin/coupons/new/code");
  await screen.findByRole("heading", { name: "코드 발행 쿠폰 정보" });
  setField("쿠폰명(필수)", "선물 1회권");
  setField("할인 금액", "3000");
}

function pickRadio(name: string) {
  fireEvent.click(screen.getByRole("radio", { name }));
}

test("CPN-05#1.2 CPN-05#2.1 CPN-05#2.3 CPN-05#2.4 CPN-01#9.9 무작위 코드 쿠폰의 등록은 총 발행 수량과 유효기간을 담아 코드 모양을 저장한다", async () => {
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  await openCodeCoupon();
  pickRadio("무작위 코드");
  setField("총 발행 수량", "50");
  setField("사용 시작일", "2027-01-01");
  setField("사용 종료일", "2027-03-31");

  press("등록");

  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  const body = callsTo("POST", "admin/coupons")[0]?.options.json;
  expect(body).toMatchObject({
    code_shape: "random",
    code: null,
    title: "선물 1회권",
    discount_amount: 3000,
    max_redemptions: 50,
    valid_from: "2027-01-01",
    valid_until: "2027-03-31",
    grant_type: "auto",
    grant_on_signup: false,
    max_uses_per_user: null,
    is_draft: false,
    is_active: true,
  });
  expect(body).not.toHaveProperty("target_type");
});

test.each([
  ["코드 모양을 고르지 않으면", null, "50", "코드 모양 항목을 입력해주세요."],
  [
    "총 발행 수량이 비면",
    "무작위 코드",
    "",
    "총 발행 수량은 1부터 10000까지 넣어 주세요.",
  ],
  [
    "총 발행 수량이 10000을 넘으면",
    "무작위 코드",
    "10001",
    "총 발행 수량은 1부터 10000까지 넣어 주세요.",
  ],
])(
  "CPN-05#1.3 CPN-05#1.7 코드 발행 쿠폰은 %s 등록하지 않는다",
  async (_label, shape, quantity, message) => {
    await openCodeCoupon();
    if (shape) pickRadio(shape);
    setField("총 발행 수량", quantity);

    press("등록");

    expect(screen.getByText(message)).toBeVisible();
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

test("CPN-05#1.7 무작위 코드 쿠폰의 임시저장은 총 발행 수량이 비어도 보낸다", async () => {
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  await openCodeCoupon();
  pickRadio("무작위 코드");

  press("임시저장");

  await waitFor(() =>
    expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
      code_shape: "random",
      max_redemptions: null,
      is_draft: true,
      is_active: false,
    }),
  );
});

const randomDraftRow = {
  ...couponRow,
  title: "선물 1회권",
  grant_type: "auto",
  max_uses_per_user: null,
  max_redemptions: 20,
  is_active: false,
  is_draft: true,
  code_shape: "random",
};

test("CPN-05#1.2 임시저장 중인 무작위 코드 쿠폰의 수정은 코드 발행 쿠폰 화면을 새 창으로 연다", async () => {
  on("GET", "admin/coupons", listBody({ items: [randomDraftRow] }));
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  renderCoupons();
  await screen.findByText("선물 1회권");

  press("수정");

  expect(open).toHaveBeenCalledWith(
    "/admin/coupons/c1/code",
    "_blank",
    "noopener,noreferrer",
  );
});

test("CPN-05#1.2 임시저장 중인 무작위 코드 쿠폰의 수정 화면은 저장된 값으로 열고 등록하면 그 쿠폰을 고친다", async () => {
  on("GET", "admin/coupons/c1", randomDraftRow);
  on("PATCH", "admin/coupons/c1", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  renderCoupons("/admin/coupons/c1/code");
  await screen.findByDisplayValue("선물 1회권");
  expect(screen.getByRole("radio", { name: "무작위 코드" })).toBeChecked();
  expect(screen.getByRole("textbox", { name: "총 발행 수량" })).toHaveValue(
    "20",
  );

  press("등록");

  await waitFor(() =>
    expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject(
      {
        code_shape: "random",
        max_redemptions: 20,
        grant_type: "auto",
        is_draft: false,
      },
    ),
  );
});

// 모양을 잃은 복제본은 코드 없는 조건형 쿠폰이 되어 누구에게나 보인다.
test("CPN-05#3.1 무작위 코드 쿠폰의 복제는 코드 모양을 유지해 저장한다", async () => {
  const source = { ...randomDraftRow, is_draft: false, is_active: true };
  on("GET", "admin/coupons/c1", source);
  on("POST", "admin/coupons", couponRow);
  renderCoupons("/admin/coupons/new?from=c1");
  fireEvent.change(await screen.findByRole("textbox", { name: "쿠폰 키" }), {
    target: { value: "gift-copy" },
  });

  press("저장");

  await waitFor(() =>
    expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
      code_shape: "random",
      code: null,
      max_redemptions: 20,
    }),
  );
});

test("목록에서 등록으로 들어간 뒤 뒤로가기는 목록으로 돌아온다", async () => {
  const { router } = renderCoupons("/admin/coupons");
  await screen.findByRole("button", { name: "쿠폰 등록" });
  await router.navigate("/admin/coupons/new");
  await screen.findByText("쿠폰 키");
  expect(router.state.location.pathname).toBe("/admin/coupons/new");

  await router.navigate(-1);
  expect(
    await screen.findByRole("button", { name: "쿠폰 등록" }),
  ).toBeVisible();
  expect(router.state.location.pathname).toBe("/admin/coupons");
});

test("없는 하위 주소는 목록으로 바꿔 보낸다", async () => {
  const { router } = renderCoupons("/admin/coupons/nowhere/x/y");
  expect(
    await screen.findByRole("button", { name: "쿠폰 등록" }),
  ).toBeVisible();
  expect(router.state.location.pathname).toBe("/admin/coupons");
});

test("고친 폼을 두고 나가면 확인을 묻고 취소하면 폼이 남는다", async () => {
  const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { router } = await openCreate();
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰 이름" }), {
    target: { value: "쓰던 중" },
  });

  await router.navigate("/admin/other");
  await waitFor(() =>
    expect(confirmSpy).toHaveBeenCalledWith(
      "저장하지 않은 변경사항이 있습니다. 나가시겠습니까?",
    ),
  );
  expect(router.state.location.pathname).toBe("/admin/coupons/new");
  expect(screen.getByRole("textbox", { name: "쿠폰 이름" })).toHaveValue(
    "쓰던 중",
  );

  confirmSpy.mockReturnValue(true);
  await router.navigate("/admin/other");
  expect(await screen.findByText("다른 화면")).toBeVisible();
});

test("고치지 않은 폼은 묻지 않고 나간다", async () => {
  const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { router } = await openCreate();
  await router.navigate("/admin/other");
  expect(await screen.findByText("다른 화면")).toBeVisible();
  expect(confirmSpy).not.toHaveBeenCalled();
});

test("저장하는 동안에도 소속 선택에 고른 소속이 그대로 보인다", async () => {
  const body = listBody({ tenants: [{ id: "t1", name: "윈 학원" }] });
  let release: () => void = () => {};
  let count = 0;
  on("GET", "admin/coupons", async () => {
    count += 1;
    if (count === 1) return body;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return body;
  });
  on("POST", "admin/coupons", couponRow);
  await openCreate();
  await screen.findByRole("option", { name: "윈 학원" });
  fillRequired();
  fireEvent.change(screen.getByRole("combobox", { name: "소속(단체 쿠폰)" }), {
    target: { value: "t1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  await waitFor(() => expect(callsTo("GET", "admin/coupons")).toHaveLength(2));
  // 저장이 끝나면 폼은 목록으로 넘어가 사라진다. 남아 있는 동안은 고른 소속이 보여야 한다.
  const select = screen.queryByRole("combobox", { name: "소속(단체 쿠폰)" });
  if (select) expect(select).toHaveDisplayValue("윈 학원");

  release();
});

const SCOPE_OPTIONS = {
  categories: [
    { key: "growth", name: "성장설계" },
    { key: "inquiry", name: "심화탐구" },
  ],
  products: [
    { id: "g1", name: "1회권", categoryName: "성장설계" },
    { id: "g5", name: "5회권", categoryName: "성장설계" },
  ],
};

async function openScope() {
  on("GET", "admin/coupons/scope-options", SCOPE_OPTIONS);
  on("POST", "admin/coupons", couponRow);
  await fillDesignated();
}

function choices(title: string) {
  return within(screen.getByRole("group", { name: title }));
}

// 저장하면 새 창을 닫는다. jsdom 의 window.close 는 문서를 없애서 가짜로 둔다.
async function savedBody() {
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  press("등록");
  await waitFor(() => expect(close).toHaveBeenCalled());
  return callsTo("POST", "admin/coupons")[0]?.options.json;
}

test("CPN-02#7.1 적용 범위는 모든 상품이 골라져 있고 특정 상품을 고르면 고른 상품을 저장한다", async () => {
  await openScope();
  const scope = choices("쿠폰 적용 범위");
  expect(scope.getByRole("radio", { name: "모든 상품" })).toBeChecked();

  fireEvent.click(scope.getByRole("radio", { name: "특정 상품" }));
  fireEvent.click(
    await scope.findByRole("checkbox", { name: "5회권 (성장설계)" }),
  );

  expect(await savedBody()).toMatchObject({
    scope_type: "product",
    scope_category_keys: [],
    scope_product_ids: ["g5"],
    excluded_product_ids: [],
  });
});

test("CPN-02#7.4 특정 카테고리의 선택지는 상품 관리의 상품 카테고리이고 고른 것을 저장한다", async () => {
  await openScope();
  const scope = choices("쿠폰 적용 범위");

  fireEvent.click(scope.getByRole("radio", { name: "특정 카테고리" }));
  fireEvent.click(await scope.findByRole("checkbox", { name: "심화탐구" }));

  expect(await savedBody()).toMatchObject({
    scope_type: "category",
    scope_category_keys: ["inquiry"],
    scope_product_ids: [],
  });
});

test("CPN-02#8.1 적용 제외 상품은 지정 안 함이 골라져 있고 상품 지정에서 고른 상품을 저장한다", async () => {
  await openScope();
  const excluded = choices("적용 제외 상품");
  expect(excluded.getByRole("radio", { name: "지정 안 함" })).toBeChecked();

  fireEvent.click(excluded.getByRole("radio", { name: "상품 지정" }));
  fireEvent.click(
    await excluded.findByRole("checkbox", { name: "1회권 (성장설계)" }),
  );

  expect(await savedBody()).toMatchObject({
    scope_type: "all",
    excluded_product_ids: ["g1"],
  });
});

test.each([
  ["쿠폰 적용 범위", "특정 카테고리", "카테고리를 하나 이상 고르세요."],
  ["쿠폰 적용 범위", "특정 상품", "상품을 하나 이상 고르세요."],
  ["적용 제외 상품", "상품 지정", "상품을 하나 이상 고르세요."],
])(
  "CPN-02#7.1 CPN-02#8.1 %s에서 %s을 고르고 대상을 비우면 저장하지 않고 알린다",
  async (title, radio, message) => {
    await openScope();
    const group = choices(title);
    fireEvent.click(group.getByRole("radio", { name: radio }));

    for (const button of ["등록", "임시저장"]) {
      press(button);
      expect(group.getByText(message)).toBeVisible();
    }
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

test("CPN-02#5.3 최소 주문 금액 줄은 비율 할인과 금액 할인 모두 상품 범위 드롭다운, 금액 칸, 단위가 있다", async () => {
  await openDesignated();
  const benefit = group("혜택 설정");

  for (const kind of ["비율 할인", "금액 할인"]) {
    fireEvent.click(benefit.getByRole("radio", { name: kind }));
    const min = benefit.getByRole("spinbutton", { name: "최소 주문 금액" });
    const row = within(min.parentElement as HTMLElement);
    const range = row.getByRole("combobox", {
      name: "최소 주문 금액 상품 범위",
    });
    expect(range).toHaveDisplayValue("모든 상품");
    expect(row.getByText("원")).toBeVisible();
    expect(min).toHaveAttribute("placeholder", "0");
  }
});

test("CPN-04#3.2 수정 화면의 최소 주문 금액 줄도 상품 범위 기본값이 모든 상품이다", async () => {
  await openDesignatedEdit();
  const min = screen.getByRole("spinbutton", { name: "최소 주문 금액" });
  const row = within(min.parentElement as HTMLElement);
  const range = row.getByRole("combobox", { name: "최소 주문 금액 상품 범위" });
  expect(range).toHaveDisplayValue("모든 상품");
  expect(row.getByText("원")).toBeVisible();
  expect(min).toHaveAttribute("placeholder", "0");
});

async function fillNewSignup() {
  fillRequired();
  fireEvent.click(screen.getByRole("radio", { name: "발급형" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "가입 시 자동 발급" }));
}

async function savedSignup() {
  press("저장");
  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  return callsTo("POST", "admin/coupons")[0]?.options.json;
}

test("CPN-03#7.8 새 가입 쿠폰은 사용 기한을 고르기 전에는 저장하지 않는다", async () => {
  await openCreate();
  await fillNewSignup();
  expect(screen.queryByRole("radio", { name: /옛 설정/ })).toBeNull();

  press("저장");

  await waitFor(() =>
    expect(toastTexts().title ?? toastTexts().description).toBe(
      "사용 기한 항목을 입력해주세요.",
    ),
  );
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("CPN-03#7.8 새 가입 쿠폰은 고른 일수로 저장한다", async () => {
  on("POST", "admin/coupons", couponRow);
  await openCreate();
  await fillNewSignup();
  fireEvent.click(screen.getByRole("radio", { name: /만료일 설정/ }));
  setField("사용 기한 일수", "14");

  expect(await savedSignup()).toMatchObject({
    grant_on_signup: true,
    valid_days: 14,
    no_expiry: false,
  });
});

test("CPN-03#7.8 옛 가입 쿠폰의 복제는 기한을 다시 골라야 저장한다", async () => {
  on("GET", "admin/coupons/c1", {
    ...couponRow,
    grant_type: "granted",
    grant_on_signup: true,
    max_uses_per_user: 1,
    valid_days: null,
    no_expiry: false,
  });
  on("POST", "admin/coupons", couponRow);
  renderCoupons("/admin/coupons/new?from=c1");
  fireEvent.change(await screen.findByRole("textbox", { name: "쿠폰 키" }), {
    target: { value: "signup-copy" },
  });
  press("저장");
  await waitFor(() => expect(toastTexts().title).toBeDefined());
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);

  fireEvent.click(screen.getByRole("radio", { name: /제한 없음/ }));

  expect(await savedSignup()).toMatchObject({
    valid_days: null,
    no_expiry: true,
  });
});

test("CPN-03#7.8 기한이 있는 가입 쿠폰의 복제는 일수를 이어받는다", async () => {
  on("GET", "admin/coupons/c1", {
    ...couponRow,
    grant_type: "granted",
    grant_on_signup: true,
    max_uses_per_user: 1,
    valid_days: 30,
    no_expiry: false,
  });
  on("POST", "admin/coupons", couponRow);
  renderCoupons("/admin/coupons/new?from=c1");
  fireEvent.change(await screen.findByRole("textbox", { name: "쿠폰 키" }), {
    target: { value: "signup-copy" },
  });

  expect(await savedSignup()).toMatchObject({
    valid_days: 30,
    no_expiry: false,
  });
});
