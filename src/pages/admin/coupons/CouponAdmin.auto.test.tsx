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

test("CPN-03#3.2 CPN-04#2.2 발행 대상(필수)은 늘 하나가 골라져 있고 처음에는 신규 회원가입이다", async () => {
  await openAuto();
  const target = within(screen.getByRole("group", { name: "발행 대상(필수)" }));

  expect(
    target.getAllByRole("radio").map((r) => r.closest("label")?.textContent),
  ).toEqual(["신규 회원가입", "첫 주문 완료", "서비스 이용 30일 이후"]);
  expect(target.getByRole("radio", { name: "신규 회원가입" })).toBeChecked();
});

test("CPN-03#3.5 발행 대상에 생일은 없다", async () => {
  await openAuto();

  expect(screen.queryByRole("radio", { name: "생일" })).toBeNull();
});

test.each(["첫 주문 완료", "서비스 이용 30일 이후"])(
  "CPN-03#3.2 발행 대상은 %s 를 고를 수 있고 한 가지만 골라진다",
  async (name) => {
    await openAuto();
    const target = within(
      screen.getByRole("group", { name: "발행 대상(필수)" }),
    );

    fireEvent.click(target.getByRole("radio", { name }));

    expect(target.getByRole("radio", { name })).toBeChecked();
    expect(
      target.getByRole("radio", { name: "신규 회원가입" }),
    ).not.toBeChecked();
    // 30일의 30은 이름에 있고 바꾸는 칸이 없다(CPN-03#3.4).
    expect(target.queryByRole("textbox")).toBeNull();
  },
);

test("CPN-03#3.2 서비스 이용 30일 이후를 고르면 30일 조건으로 발급되는 쿠폰을 만든다", async () => {
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  const { router } = await openAuto();
  fill();
  fireEvent.click(screen.getByRole("radio", { name: "서비스 이용 30일 이후" }));

  press("등록");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    grant_type: "granted",
    grant_on_signup: false,
    grant_on_first_order: false,
    grant_after_30_days: true,
    valid_until: null,
  });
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

test("CPN-03#7.7 CPN-04#2.2 사용 기한은 만료일 설정과 제한 없음 가운데 고르고 각 설명이 보인다", async () => {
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

// 지금 저장할 수 있는 조합(신규 회원가입, 제한 없음, 1회)을 채운다.
function fill(
  expiryName: string | null = "제한 없음",
  usesName: string | null = "제한",
  count = "1",
) {
  setName("가입 축하");
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 금액" }), {
    target: { value: "3000" },
  });
  if (expiryName)
    fireEvent.click(
      within(screen.getByRole("group", { name: "사용 기한" })).getByRole(
        "radio",
        { name: expiryName },
      ),
    );
  if (usesName) {
    const uses = within(screen.getByRole("group", { name: "사용 횟수" }));
    fireEvent.click(uses.getByRole("radio", { name: usesName }));
    if (usesName === "제한")
      fireEvent.change(uses.getByRole("textbox"), {
        target: { value: count },
      });
  }
}

test.each([
  ["등록", false],
  ["임시저장", true],
])(
  "%s 버튼은 신규 가입 때 발급되는 기한 없는 쿠폰을 만든다",
  async (button, isDraft) => {
    on("POST", "admin/coupons", couponRow);
    // jsdom 의 close 는 문서를 없앤다. 스크립트가 열지 않은 창처럼 두면 목록으로 간다.
    vi.spyOn(window, "close").mockImplementation(() => {});
    const { router } = await openAuto();
    fill();

    press(button);

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/coupons"),
    );
    expect(callsTo("POST", "admin/coupons")).toHaveLength(1);
    expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
      title: "가입 축하",
      discount_amount: 3000,
      grant_type: "granted",
      grant_on_signup: true,
      grant_on_first_order: false,
      grant_after_30_days: false,
      valid_days: null,
      no_expiry: true,
      valid_from: null,
      valid_until: null,
      max_uses_per_user: 1,
      max_redemptions: null,
      is_draft: isDraft,
      is_active: !isDraft,
    });
  },
);

test("첫 주문 완료를 고르면 첫 주문 때 발급되는 쿠폰을 만든다", async () => {
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  const { router } = await openAuto();
  fill();
  fireEvent.click(screen.getByRole("radio", { name: "첫 주문 완료" }));

  press("등록");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    grant_type: "granted",
    grant_on_signup: false,
    grant_on_first_order: true,
    is_draft: false,
    is_active: true,
  });
});

function chooseDays(value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "사용 기한 일수" }), {
    target: { value },
  });
}

test("만료일 설정의 일수를 발급일부터 세는 기한으로 저장한다", async () => {
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  const { router } = await openAuto();
  fill("만료일 설정");
  chooseDays("30");

  press("등록");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    valid_days: 30,
    no_expiry: false,
    valid_until: null,
  });
});

test.each([
  ["", "사용 기한 항목을 입력해주세요."],
  ["0", "사용 기한은 1일부터 36500일까지 넣어 주세요."],
  ["36501", "사용 기한은 1일부터 36500일까지 넣어 주세요."],
])("만료일 설정의 일수가 '%s' 이면 저장하지 않는다", async (value, message) => {
  await openAuto();
  fill("만료일 설정");
  chooseDays(value);

  for (const button of ["등록", "임시저장"]) {
    press(button);
    expect(
      screen.getByRole("group", { name: "사용 기한" }),
    ).toHaveAccessibleDescription(message);
  }
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

const UNSUPPORTED = "아직 저장할 수 없는 설정이에요.";

test.each([
  [null, "제한", "1", "사용 기한", "사용 기한 항목을 입력해주세요."],
  ["제한 없음", null, "1", "사용 횟수", "사용 횟수 항목을 입력해주세요."],
  ["제한 없음", "제한", "", "사용 횟수", "사용 횟수 항목을 입력해주세요."],
  // 아래는 저장할 칸이 없거나 DB 제약에 어긋나 조용히 다른 값으로 만들지 않는다.
  ["제한 없음", "제한", "2", "사용 횟수", UNSUPPORTED],
  ["제한 없음", "제한 없음", "", "사용 횟수", UNSUPPORTED],
])(
  "사용 기한 %s, 사용 횟수 %s %s 는 %s 칸에서 막는다",
  async (expiryName, usesName, count, groupName, message) => {
    await openAuto();
    fill(expiryName, usesName, count);

    for (const button of ["등록", "임시저장"]) {
      press(button);
      expect(
        screen.getByRole("group", { name: groupName }),
      ).toHaveAccessibleDescription(message);
    }
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

const autoDraft = {
  ...couponRow,
  title: "가입 축하 쿠폰",
  discount_amount: 3000,
  grant_on_signup: true,
  no_expiry: true,
  is_active: false,
  is_draft: true,
};

const firstOrderDraft = {
  ...autoDraft,
  grant_on_signup: false,
  grant_on_first_order: true,
  no_expiry: false,
  valid_days: 14,
};

async function openAutoEdit() {
  on("GET", "admin/coupons/c1", autoDraft);
  const view = renderCoupons("/admin/coupons/c1/auto");
  await screen.findByDisplayValue("가입 축하 쿠폰");
  return view;
}

test("CPN-03#3.2 목록의 발행 대상은 30일 쿠폰의 조건 이름을 보인다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [
        { ...autoDraft, grant_on_signup: false, grant_after_30_days: true },
      ],
    }),
  );
  renderCoupons();

  expect(
    await screen.findByRole("cell", { name: "서비스 이용 30일 이후" }),
  ).toBeVisible();
});

test("임시저장한 자동발급 쿠폰의 수정은 목록에서 전용 화면을 새 창으로 연다", async () => {
  on("GET", "admin/coupons", listBody({ items: [autoDraft] }));
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const { router } = renderCoupons();

  fireEvent.click(await screen.findByRole("button", { name: "수정" }));

  expect(open).toHaveBeenCalledWith(
    "/admin/coupons/c1/auto",
    "_blank",
    "noopener,noreferrer",
  );
  expect(router.state.location.pathname).toBe("/admin/coupons");
});

test("자동발급 쿠폰 수정 화면은 등록과 같은 칸에 저장된 값을 채워 연다", async () => {
  await openAutoEdit();

  expect(
    screen.getByRole("heading", { level: 1, name: "자동 발급 쿠폰 정보" }),
  ).toBeVisible();
  expect(screen.getByRole("radio", { name: "신규 회원가입" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "금액 할인" })).toBeChecked();
  expect(screen.getByRole("spinbutton", { name: "할인 금액" })).toHaveValue(
    3000,
  );
  const expiry = within(screen.getByRole("group", { name: "사용 기한" }));
  expect(expiry.getByRole("radio", { name: "제한 없음" })).toBeChecked();
  const uses = within(screen.getByRole("group", { name: "사용 횟수" }));
  expect(uses.getByRole("radio", { name: "제한" })).toBeChecked();
  expect(uses.getByRole("textbox", { name: "최대 사용 횟수" })).toHaveValue(
    "1",
  );
  expect(screen.getByRole("textbox", { name: "총 발행 수량" })).toHaveValue("");
});

test("자동발급 쿠폰 수정 화면의 등록은 같은 쿠폰을 고쳐 저장한다", async () => {
  on("PATCH", "admin/coupons/c1", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  const { router } = await openAutoEdit();
  setName("가입 환영 쿠폰");

  press("등록");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject({
    title: "가입 환영 쿠폰",
    grant_type: "granted",
    grant_on_signup: true,
    valid_until: null,
    max_uses_per_user: 1,
    is_draft: false,
    is_active: true,
  });
});

test("CPN-03#3.2 30일 이후 임시저장 쿠폰도 전용 화면에서 그 조건을 채워 연다", async () => {
  on("GET", "admin/coupons/c1", {
    ...autoDraft,
    grant_on_signup: false,
    grant_after_30_days: true,
  });
  await openAuto("/admin/coupons/c1/auto");
  await screen.findByDisplayValue("가입 축하 쿠폰");

  expect(
    screen.getByRole("radio", { name: "서비스 이용 30일 이후" }),
  ).toBeChecked();
});

test("CPN-03#7.7 자동발급 쿠폰은 저장된 종료일이 있어도 비워서 저장한다", async () => {
  on("GET", "admin/coupons/c1", { ...autoDraft, valid_until: "2026-09-30" });
  on("PATCH", "admin/coupons/c1", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  const { router } = await openAuto("/admin/coupons/c1/auto");
  await screen.findByDisplayValue("가입 축하 쿠폰");

  press("등록");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject({
    valid_until: null,
  });
});

test("첫 주문 완료 임시저장 쿠폰의 수정도 전용 화면을 새 창으로 연다", async () => {
  on("GET", "admin/coupons", listBody({ items: [firstOrderDraft] }));
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  renderCoupons();

  fireEvent.click(await screen.findByRole("button", { name: "수정" }));

  expect(open).toHaveBeenCalledWith(
    "/admin/coupons/c1/auto",
    "_blank",
    "noopener,noreferrer",
  );
});

test("첫 주문 완료 쿠폰의 수정 화면은 저장된 조건과 일수를 채워 연다", async () => {
  on("GET", "admin/coupons/c1", firstOrderDraft);
  await openAuto("/admin/coupons/c1/auto");
  await screen.findByDisplayValue("가입 축하 쿠폰");

  expect(screen.getByRole("radio", { name: "첫 주문 완료" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "만료일 설정" })).toBeChecked();
  expect(screen.getByRole("textbox", { name: "사용 기한 일수" })).toHaveValue(
    "14",
  );
});

const LEGACY = "발급일부터 6개월(옛 설정)";
const legacyDraft = { ...autoDraft, no_expiry: false };

test("CPN-03#7.8 기한을 고르지 않은 옛 가입 쿠폰은 옛 설정이 골라져 있고 그대로 저장한다", async () => {
  on("GET", "admin/coupons/c1", legacyDraft);
  on("PATCH", "admin/coupons/c1", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  const { router } = await openAuto("/admin/coupons/c1/auto");
  await screen.findByDisplayValue("가입 축하 쿠폰");
  expect(screen.getByRole("radio", { name: LEGACY })).toBeChecked();

  press("등록");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject({
    grant_on_signup: true,
    valid_days: null,
    no_expiry: false,
    valid_until: null,
  });
});

test("CPN-03#7.8 옛 설정은 새 가입 쿠폰과 기한을 저장한 옛 아닌 쿠폰에 보이지 않는다", async () => {
  await openAuto();
  expect(screen.queryByRole("radio", { name: LEGACY })).toBeNull();
});

test("CPN-03#7.8 옛 가입 쿠폰이라도 발행 대상을 바꾸면 옛 설정은 고를 수 없어 기한을 다시 고른다", async () => {
  on("GET", "admin/coupons/c1", legacyDraft);
  await openAuto("/admin/coupons/c1/auto");
  await screen.findByDisplayValue("가입 축하 쿠폰");

  fireEvent.click(screen.getByRole("radio", { name: "첫 주문 완료" }));
  expect(screen.queryByRole("radio", { name: LEGACY })).toBeNull();
  press("등록");

  expect(
    screen.getByRole("group", { name: "사용 기한" }),
  ).toHaveAccessibleDescription("사용 기한 항목을 입력해주세요.");
  expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(0);
});

test("기한을 저장한 적 없는 첫 주문 임시저장 쿠폰은 사용 기한을 다시 고르게 한다", async () => {
  on("GET", "admin/coupons/c1", { ...firstOrderDraft, valid_days: null });
  await openAuto("/admin/coupons/c1/auto");
  await screen.findByDisplayValue("가입 축하 쿠폰");

  const expiry = within(screen.getByRole("group", { name: "사용 기한" }));
  for (const radio of expiry.getAllByRole("radio")) {
    expect(radio).not.toBeChecked();
  }
});

test.each([
  ["임시저장이 아닌 쿠폰", { is_draft: false, is_active: true }],
  ["지정 발행 임시저장 쿠폰", { grant_on_signup: false }],
])("%s 은 자동발급 수정 화면으로 열지 않는다", async (_name, over) => {
  on("GET", "admin/coupons/c1", { ...autoDraft, ...over });
  const { router } = renderCoupons("/admin/coupons/c1/auto");

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
});

// 자동발급 쿠폰도 지정 발행 쿠폰과 같다(CPN-03#5).
test("자동발급 등록도 단독 사용이 골라져 있고 함께 사용은 고를 수 없다", async () => {
  await openAuto();

  expect(
    screen.getByRole("radio", { name: "단독으로만 사용 가능" }),
  ).toBeChecked();
  expect(
    screen.getByRole("radio", { name: "다른 쿠폰과 함께 사용 가능" }),
  ).toBeDisabled();
});

test("자동발급 혜택 종류에도 서비스 제공이 있고 저장하지 않는다", async () => {
  await openAuto();
  setName("가입 선물 쿠폰");
  const expiry = within(screen.getByRole("group", { name: "사용 기한" }));
  fireEvent.click(expiry.getByRole("radio", { name: "제한 없음" }));
  const uses = within(screen.getByRole("group", { name: "사용 횟수" }));
  fireEvent.click(uses.getByRole("radio", { name: "제한" }));
  fireEvent.change(uses.getByRole("textbox", { name: "최대 사용 횟수" }), {
    target: { value: "1" },
  });

  fireEvent.click(screen.getByRole("radio", { name: "서비스 제공" }));

  for (const name of ["등록", "임시저장"]) {
    press(name);
    expect(screen.getByText("아직 저장할 수 없는 설정이에요.")).toBeVisible();
  }
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

const SCOPE_OPTIONS = {
  categories: [{ key: "growth", name: "성장설계" }],
  products: [{ id: "g5", name: "5회권", categoryName: "성장설계" }],
};

function choices(title: string) {
  return within(screen.getByRole("group", { name: title }));
}

test("CPN-03#6.1 적용 범위의 선택지는 셋이고 처음에는 모든 상품이다", async () => {
  await openAuto();
  const scope = choices("쿠폰 적용 범위");

  expect(
    scope.getAllByRole("radio").map((r) => r.closest("label")?.textContent),
  ).toEqual(["모든 상품", "특정 카테고리", "특정 상품"]);
  expect(scope.getByRole("radio", { name: "모든 상품" })).toBeChecked();
});

test("CPN-03#6.2 적용 제외 상품의 선택지는 둘이고 처음에는 지정 안 함이다", async () => {
  await openAuto();
  const excluded = choices("적용 제외 상품");

  expect(
    excluded.getAllByRole("radio").map((r) => r.closest("label")?.textContent),
  ).toEqual(["지정 안 함", "상품 지정"]);
  expect(excluded.getByRole("radio", { name: "지정 안 함" })).toBeChecked();
});

test("CPN-03#6.3 특정 카테고리는 상품 카테고리를 골라 저장하고, 비우면 저장하지 않는다", async () => {
  on("GET", "admin/coupons/scope-options", SCOPE_OPTIONS);
  on("POST", "admin/coupons", couponRow);
  const close = vi.spyOn(window, "close").mockImplementation(() => {});
  await openAuto();
  setName("가입 선물 쿠폰");
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 금액" }), {
    target: { value: "2000" },
  });
  const expiry = choices("사용 기한");
  fireEvent.click(expiry.getByRole("radio", { name: "제한 없음" }));
  const uses = choices("사용 횟수");
  fireEvent.click(uses.getByRole("radio", { name: "제한" }));
  fireEvent.change(uses.getByRole("textbox", { name: "최대 사용 횟수" }), {
    target: { value: "1" },
  });

  const scope = choices("쿠폰 적용 범위");
  fireEvent.click(scope.getByRole("radio", { name: "특정 카테고리" }));
  press("등록");
  expect(scope.getByText("카테고리를 하나 이상 고르세요.")).toBeVisible();
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);

  fireEvent.click(await scope.findByRole("checkbox", { name: "성장설계" }));
  press("등록");
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    scope_type: "category",
    scope_category_keys: ["growth"],
  });
});

test("CPN-03#4.5 자동발급 등록의 최소 주문 금액 줄도 상품 범위 드롭다운이 있다", async () => {
  await openAuto();

  for (const kind of ["비율 할인", "금액 할인"]) {
    fireEvent.click(screen.getByRole("radio", { name: kind }));
    const min = screen.getByRole("spinbutton", { name: "최소 주문 금액" });
    const row = within(min.parentElement as HTMLElement);
    const range = row.getByRole("combobox", {
      name: "최소 주문 금액 상품 범위",
    });
    expect(range).toHaveDisplayValue("모든 상품");
    expect(row.getByText("원")).toBeVisible();
    expect(min).toHaveAttribute("placeholder", "0");
  }
});
