// 쿠폰 목록 표. 7칸 구성과 칸 표시, 헤더 범위, 고정 관리 칸, 아이콘 버튼 이름, 부가 조회 열화를 확인한다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import { couponKeys } from "@/pages/admin/coupons/api";
import { callsTo, on, resetApi } from "@/pages/admin/coupons/fakeApi";
import {
  couponRow,
  listBody,
  renderCoupons,
} from "@/pages/admin/coupons/testKit";

const LIST_LABEL = "쿠폰 목록을 불러오는 중입니다.";

// 첫 요청은 바로, 이후 요청은 release 를 부를 때까지 붙잡는다.
function holdAfterFirstList(next: unknown) {
  let release: () => void = () => {};
  let count = 0;
  on("GET", "admin/coupons", async () => {
    count += 1;
    if (count === 1) return listBody();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return next;
  });
  return () => release();
}

beforeEach(() => {
  resetApi();
  on("GET", "admin/coupons", listBody());
});

test("목록 헤더는 열 범위를 갖고 관리 칸은 고정되며 행 hover 색이 맞는다", async () => {
  renderCoupons();
  const end = await screen.findByRole("button", { name: "종료하기" });

  const headers = screen.getAllByRole("columnheader");
  for (const header of headers) expect(header).toHaveAttribute("scope", "col");

  const sticky = end.closest("td");
  expect(sticky).toHaveClass("sticky", "right-0", "group-hover:bg-muted");
  expect(end.closest("tr")).toHaveClass("group");
  expect(callsTo("GET", "admin/coupons")).toHaveLength(1);
});

test("목록 표는 이름 붙은 가로 스크롤 영역 안에 있고 낱말 단위로 줄바꿈한다", async () => {
  renderCoupons();
  const end = await screen.findByRole("button", { name: "종료하기" });

  const region = screen.getByRole("region", { name: "쿠폰 목록" });
  expect(region).toContainElement(end);
  expect(end.closest("table")).toHaveClass("break-keep");
});

test("목록 칸은 명세의 7칸 순서다", async () => {
  renderCoupons();
  await screen.findByText("선물 쿠폰");

  expect(
    screen.getAllByRole("columnheader").map((header) => header.textContent),
  ).toEqual([
    "쿠폰명/혜택",
    "발행대상",
    "상태",
    "사용/발행",
    "사용기간",
    "등록일자",
    "관리하기",
  ]);
});

// 머리글 이름으로 첫 행의 칸을 찾는다.
function cellOf(name: string): HTMLElement {
  const headers = screen.getAllByRole("columnheader");
  const header = screen.getByRole("columnheader", { name });
  const row = screen.getAllByRole("row")[1] as HTMLElement;
  return row.querySelectorAll("td")[headers.indexOf(header)] as HTMLElement;
}

test("사용기간은 시작일과 종료일을 두 줄로 보이고 기간이 없으면 - 다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [
        { ...couponRow, valid_from: "2026-09-01", valid_until: "2026-09-30" },
      ],
    }),
  );
  const first = renderCoupons();
  await screen.findByText("선물 쿠폰");
  const lines = [...cellOf("사용기간").children].map(
    (line) => line.textContent,
  );
  expect(lines).toEqual(["2026. 09. 01 부터", "2026. 09. 30 까지"]);
  first.unmount();

  on("GET", "admin/coupons", listBody());
  const second = renderCoupons();
  await screen.findByText("선물 쿠폰");
  expect(cellOf("사용기간").textContent).toBe("-");
  second.unmount();

  on(
    "GET",
    "admin/coupons",
    listBody({ items: [{ ...couponRow, valid_until: "2026-09-30" }] }),
  );
  renderCoupons();
  await screen.findByText("선물 쿠폰");
  expect(cellOf("사용기간").textContent).toBe("2026. 09. 30 까지");
});

test("등록일자는 등록한 날을 YYYY. MM. DD 로 보인다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [{ ...couponRow, created_at: "2026-09-14T12:00:00Z" }],
    }),
  );
  renderCoupons();
  await screen.findByText("선물 쿠폰");
  expect(cellOf("등록일자").textContent).toBe("2026. 09. 14");
});

test("쿠폰명/혜택 칸은 쿠폰명 아래에 혜택을 작은 회색 글씨로 보인다", async () => {
  renderCoupons();
  await screen.findByText("선물 쿠폰");
  const cell = cellOf("쿠폰명/혜택");
  expect(cell.children[0]?.textContent).toBe("선물 쿠폰");
  const benefit = cell.children[1] as HTMLElement;
  expect(benefit.textContent).toBe("1,000원 할인 (0원 이상 구매시)");
  expect(benefit).toHaveClass("text-xs", "text-muted-foreground");
});

test("비율 할인 쿠폰의 혜택 줄은 할인 비율, 최소 주문 금액, 최대 할인 금액 순서다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [
        {
          ...couponRow,
          discount_type: "rate",
          discount_amount: null,
          discount_rate: 10,
          max_discount_amount: 10000,
          min_amount: 50000,
        },
      ],
    }),
  );
  renderCoupons();
  await screen.findByText("선물 쿠폰");
  const benefit = cellOf("쿠폰명/혜택").children[1] as HTMLElement;
  expect(benefit.textContent).toBe(
    "10% 할인 (50,000원 이상 구매시 / 최대 10,000원)",
  );
});

test("사용 건수, 발급 이력 버튼 게이트, 열화(null)가 예전과 같다", async () => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [
        { ...(listBody().items[0] as object), id: "c1", grant_type: "auto" },
      ],
      redemptionStats: {
        byCoupon: { c1: { active: 2, total: 3 } },
        truncated: true,
      },
      grantedCouponIds: ["c1"],
    }),
  );
  const first = renderCoupons();
  expect(await screen.findByText("2+회/무제한")).toBeVisible();
  expect(screen.getByRole("button", { name: "발급 이력" })).toBeVisible();
  first.unmount();

  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [
        { ...(listBody().items[0] as object), id: "c1", grant_type: "auto" },
      ],
      redemptionStats: null,
      grantedCouponIds: null,
      tenants: null,
    }),
  );
  renderCoupons();
  expect(await screen.findByText("0회/무제한")).toBeVisible();
  expect(screen.queryByRole("button", { name: "발급 이력" })).toBeNull();
});

test("처음 받는 동안은 표 스켈레톤이 보이고 응답이 오면 행으로 바뀐다", async () => {
  let release: () => void = () => {};
  on("GET", "admin/coupons", async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return listBody();
  });
  renderCoupons();

  expect(await screen.findByRole("status", { name: LIST_LABEL })).toBeVisible();
  expect(screen.queryByText("선물 쿠폰")).toBeNull();

  release();
  expect(await screen.findByText("선물 쿠폰")).toBeVisible();
  expect(screen.queryByRole("status", { name: LIST_LABEL })).toBeNull();
});

test("창 포커스 같은 백그라운드 재조회는 행을 그대로 두고 스켈레톤을 띄우지 않는다", async () => {
  const release = holdAfterFirstList(listBody());
  const { client } = renderCoupons();
  await screen.findByText("선물 쿠폰");

  const refetching = client.refetchQueries({ queryKey: couponKeys.list() });
  await waitFor(() => expect(callsTo("GET", "admin/coupons")).toHaveLength(2));

  expect(screen.getByText("선물 쿠폰")).toBeVisible();
  expect(screen.queryByRole("status", { name: LIST_LABEL })).toBeNull();
  release();
  await refetching;
});

test("제목 아래 한 줄에 쿠폰 등록 버튼이 있고 초기화 버튼은 없다", async () => {
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  renderCoupons();
  await screen.findByText("선물 쿠폰");

  expect(screen.queryByRole("button", { name: "초기화" })).toBeNull();
  const create = screen.getByRole("button", { name: "쿠폰 등록" });
  expect(create.closest('[data-slot="coupon-toolbar"]')).not.toBeNull();
  fireEvent.click(create);
  fireEvent.click(
    await screen.findByRole("button", { name: "코드 발행 쿠폰" }),
  );
  expect(open).toHaveBeenCalledTimes(1);
});

test("쿠폰을 저장하면 옛 목록을 비우고 새로 받은 뒤 목록으로 돌아온다", async () => {
  const release = holdAfterFirstList(
    listBody({
      items: [{ ...couponRow, slug: "new-slug", title: "저장한 쿠폰" }],
    }),
  );
  on("POST", "admin/coupons", couponRow);
  const { client, router } = renderCoupons("/admin/coupons/new");
  await screen.findByText("쿠폰 키");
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
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() => expect(callsTo("GET", "admin/coupons")).toHaveLength(2));
  expect(client.getQueryData(couponKeys.list())).toBeUndefined();

  release();
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/coupons"),
  );
  // 폼이 아직 떠 있는 동안에는 슬러그 중복 안내에도 같은 글자가 나오므로 목록 영역 안에서만 찾는다.
  const region = await screen.findByRole("region", { name: "쿠폰 목록" });
  expect(await within(region).findByText("저장한 쿠폰")).toBeVisible();
});

// 대기, 진행 중, 종료, 임시저장 중 한 건씩. 날짜는 오늘이 언제든 상태가 같다.
const ONE_PER_STATUS = [
  { ...couponRow, id: "c1", title: "진행 쿠폰" },
  { ...couponRow, id: "c2", title: "대기 쿠폰", valid_from: "2999-01-01" },
  { ...couponRow, id: "c3", title: "종료 쿠폰", valid_until: "2000-01-01" },
  {
    ...couponRow,
    id: "c4",
    title: "임시 쿠폰",
    is_draft: true,
    is_active: false,
  },
];

// 목록에 보이는 행의 쿠폰명.
function shownTitles() {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.querySelector("td > div")?.textContent);
}

// CPN-01#2. 임시저장 중 쿠폰이 들어갈 탭은 정해지지 않아(CPN-Q1) "전체"에만 보인다.
test("상태 탭 넷은 그 상태의 쿠폰 수를 보이고 누르면 그 상태만 남긴다", async () => {
  on("GET", "admin/coupons", listBody({ items: ONE_PER_STATUS }));
  renderCoupons();
  await screen.findByText("진행 쿠폰");

  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "전체(4)",
    "대기(1)",
    "진행 중(1)",
    "종료(1)",
  ]);
  expect(shownTitles()).toEqual([
    "진행 쿠폰",
    "대기 쿠폰",
    "종료 쿠폰",
    "임시 쿠폰",
  ]);

  fireEvent.click(screen.getByRole("tab", { name: "대기(1)" }));
  expect(shownTitles()).toEqual(["대기 쿠폰"]);
  fireEvent.click(screen.getByRole("tab", { name: "진행 중(1)" }));
  expect(shownTitles()).toEqual(["진행 쿠폰"]);
  fireEvent.click(screen.getByRole("tab", { name: "종료(1)" }));
  expect(shownTitles()).toEqual(["종료 쿠폰"]);
  fireEvent.click(screen.getByRole("tab", { name: "전체(4)" }));
  expect(shownTitles()).toHaveLength(4);
});

// CPN-01#3. 무엇으로 찾는지는 정해지지 않아(CPN-Q2) 어느 답에도 들어가는 쿠폰명으로 찾는다.
test("검색 버튼을 눌러야 입력한 말이 든 쿠폰명만 남긴다", async () => {
  on("GET", "admin/coupons", listBody({ items: ONE_PER_STATUS }));
  renderCoupons();
  await screen.findByText("진행 쿠폰");

  fireEvent.change(screen.getByRole("searchbox", { name: "검색기능" }), {
    target: { value: " 대기 " },
  });
  expect(shownTitles()).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "검색버튼" }));
  expect(shownTitles()).toEqual(["대기 쿠폰"]);

  // 탭의 수는 검색과 상관없이 그 상태의 쿠폰 수다(CPN-01#2.2).
  expect(screen.getByRole("tab", { name: "전체(4)" })).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "종료(1)" }));
  expect(screen.getByText("등록된 데이터가 없습니다.")).toBeVisible();
});

// CPN-01#1.2.
test("상태 탭 아래 한 줄에 검색칸, 검색 버튼, 쿠폰 등록 버튼이 차례로 있다", async () => {
  renderCoupons();
  await screen.findByText("선물 쿠폰");

  const parts = [
    screen.getByRole("tablist"),
    screen.getByRole("searchbox", { name: "검색기능" }),
    screen.getByRole("button", { name: "검색버튼" }),
    screen.getByRole("button", { name: "쿠폰 등록" }),
    screen.getByRole("table"),
  ];
  parts.slice(1).forEach((part, i) => {
    expect(
      (parts[i] as HTMLElement).compareDocumentPosition(part) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
  const toolbar = parts[1]?.closest('[data-slot="coupon-toolbar"]');
  expect(toolbar).toContainElement(parts[2] as HTMLElement);
  expect(toolbar).toContainElement(parts[3] as HTMLElement);
  expect(toolbar).not.toContainElement(parts[0] as HTMLElement);
});

test("휴대폰 폭에서는 툴바가 줄바꿈되고 검색칸은 컨테이너 안에서 늘어난다", async () => {
  renderCoupons();
  await screen.findByText("선물 쿠폰");

  const input = screen.getByRole("searchbox", { name: "검색기능" });
  const form = input.closest("form") as HTMLElement;
  const toolbar = form.closest('[data-slot="coupon-toolbar"]') as HTMLElement;
  expect(toolbar).toHaveClass("flex-wrap");
  expect(form).toHaveClass("w-full", "sm:w-auto");
  expect(input).toHaveClass("min-w-0", "flex-1", "sm:w-60", "sm:flex-none");
  expect(input).not.toHaveClass("w-60");
});

// CPN-01#15. 복사하는 값과 시작 상태, 여는 화면은 정해지지 않았다(CPN-Q15).
// 원본 값을 채운 등록 화면을 열고, 저장하기 전에는 아무것도 만들지 않는다.
test("모든 상태의 쿠폰에 복제가 있다", async () => {
  on("GET", "admin/coupons", listBody({ items: ONE_PER_STATUS }));
  renderCoupons();
  await screen.findByText("진행 쿠폰");

  for (const row of screen.getAllByRole("row").slice(1)) {
    expect(
      within(row).getByRole("button", { name: "복제" }),
    ).toBeInTheDocument();
  }
});

test("보기 권한에는 복제가 없다", async () => {
  renderCoupons("/admin/coupons", false);
  await screen.findByText("선물 쿠폰");
  expect(screen.queryByRole("button", { name: "복제" })).toBeNull();
});

test("복제를 누르면 그 쿠폰의 값을 채운 새 쿠폰을 만든다", async () => {
  const source = {
    ...couponRow,
    title: "원본 쿠폰",
    code: "WIN-AAAA-BBBB",
    discount_amount: 3000,
    valid_until: "2000-01-01",
    is_active: false,
    ended_at: "2000-01-02T00:00:00Z",
  };
  on("GET", "admin/coupons", listBody({ items: [source] }));
  on("GET", "admin/coupons/c1", source);
  on("POST", "admin/coupons", couponRow);
  const { router } = renderCoupons();

  fireEvent.click(await screen.findByRole("button", { name: "복제" }));
  expect(await screen.findByRole("textbox", { name: "쿠폰 이름" })).toHaveValue(
    "원본 쿠폰",
  );
  expect(router.state.location.pathname).toBe("/admin/coupons/new");
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);

  // 쿠폰 키와 코드는 쿠폰마다 하나라 비워 둔다.
  const slug = screen.getByRole("textbox", { name: "쿠폰 키" });
  expect(slug).toHaveValue("");
  fireEvent.change(slug, { target: { value: "gift-copy" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));

  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    slug: "gift-copy",
    code: null,
    title: "원본 쿠폰",
    discount_amount: 3000,
    valid_until: "2000-01-01",
    grant_type: "granted",
    max_uses_per_user: 1,
    max_redemptions: null,
    is_active: true,
  });
  expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(0);
});

// CPN-01#12. 상태마다 보이는 버튼이 다르다. 이력 버튼은 정본의 이 목록 밖이라 세지 않는다.
test.each([
  ["임시저장 중", "임시 쿠폰", ["수정", "종료하기", "복제"]],
  ["진행 중", "진행 쿠폰", ["종료하기", "복제"]],
  ["대기", "대기 쿠폰", ["종료하기", "복제"]],
  ["종료", "종료 쿠폰", ["복제"]],
])("%s 쿠폰의 관리하기 칸 글자 버튼", async (_status, title, expected) => {
  on("GET", "admin/coupons", listBody({ items: ONE_PER_STATUS }));
  renderCoupons();
  const row = (await screen.findByText(title)).closest("tr") as HTMLElement;

  expect(
    within(row)
      .getAllByRole("button")
      .map((button) => button.textContent)
      .filter(Boolean),
  ).toEqual(expected);
});

// CPN-01#9. "/" 뒤 숫자의 모양은 정해지지 않아 숫자 그대로 둔다.
test.each([
  ["진행 중", {}, "24회/100"],
  ["임시저장 중", { is_draft: true, is_active: false }, "0회/100"],
])("%s 쿠폰의 사용/발행 칸", async (_status, over, expected) => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [{ ...couponRow, ...over, max_redemptions: 100 }],
      redemptionStats: {
        byCoupon: { c1: { active: 24, total: 24 } },
        truncated: false,
      },
    }),
  );
  renderCoupons();
  await screen.findByText("선물 쿠폰");
  expect(cellOf("사용/발행").textContent).toBe(expected);
});

// CPN-01#7. 받는 고객을 보인다. 자동으로 들어가는 조건이 있으면 그 조건을, 아니면 대상 범위를 보인다.
test.each([
  ["가입하면 들어가는 쿠폰", { grant_on_signup: true }, "신규 회원 가입 고객"],
  ["첫 주문에 들어가는 쿠폰", { grant_on_first_order: true }, "첫 주문 완료"],
  ["누구나 쓰는 쿠폰", { grant_type: "auto" }, "전체 고객"],
  ["골라서 주는 쿠폰", {}, "특정 고객"],
  ["한 소속의 쿠폰", { grant_type: "auto", tenant_id: "t1" }, "가나학원"],
  // 소속 이름을 못 받았을 때 "전체 고객"으로 넓혀 보이지 않는다.
  ["소속 이름이 없는 쿠폰", { grant_type: "auto", tenant_id: "t9" }, ""],
  [
    "발행 대상이 전체 고객인 지정 발행 쿠폰",
    { target_type: "all" },
    "전체 고객",
  ],
  ["발행 대상이 특정 고객인 쿠폰", { target_type: "customer" }, "특정 고객"],
  [
    "발행 대상이 특정 그룹인 쿠폰",
    { target_type: "group", target_tenant_ids: ["t1", "t2"] },
    "가나학원, 다라학원",
  ],
  [
    "고른 그룹의 이름을 다 모르는 쿠폰",
    { target_type: "group", target_tenant_ids: ["t1", "t9"] },
    "",
  ],
  // 코드 발행 쿠폰이 이 칸에 보일 값은 정해지지 않아(CPN-Q6) 전과 같이 둔다.
  ["코드 쿠폰", { grant_type: "auto", code: "WIN-AAAA-BBBB" }, "조건형"],
])("%s의 발행대상 칸", async (_label, over, expected) => {
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [{ ...couponRow, ...over }],
      tenants: [
        { id: "t1", name: "가나학원" },
        { id: "t2", name: "다라학원" },
      ],
    }),
  );
  renderCoupons();
  await screen.findByText("선물 쿠폰");
  expect(cellOf("발행대상").textContent).toBe(expected);
});

test("CPN-01#9.3 CPN-05#4.2 무작위 코드 쿠폰의 사용/발행 칸을 누르면 쿠폰 사용내역 창을 새 창으로 연다", async () => {
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  on(
    "GET",
    "admin/coupons",
    listBody({
      items: [{ ...couponRow, code_shape: "random", max_redemptions: 3 }],
    }),
  );
  renderCoupons();
  await screen.findByText("선물 쿠폰");

  fireEvent.click(
    within(cellOf("사용/발행")).getByRole("button", { name: /회\/3/ }),
  );

  expect(open).toHaveBeenCalledWith(
    "/admin/coupons/c1/history",
    "_blank",
    "noopener,noreferrer",
  );
});

test("CPN-01#9.3 코드를 만들지 않는 쿠폰의 사용/발행 칸은 누르는 칸이 아니다", async () => {
  on("GET", "admin/coupons", listBody({ items: [couponRow] }));
  renderCoupons();
  await screen.findByText("선물 쿠폰");

  expect(within(cellOf("사용/발행")).queryByRole("button")).toBeNull();
});

test("쿠폰 목록의 건수 줄은 흐린 글자이고 숫자만 강조색이다", async () => {
  renderCoupons();
  const count = await screen.findByText("1", {
    selector: "span.text-primary",
  });
  expect(count.parentElement).toHaveTextContent("전체 1건");
  expect(count.parentElement).toHaveClass(
    "font-medium",
    "text-muted-foreground",
  );
});
