// 지정 발행 쿠폰의 발행 대상(CPN-02#3, CPN-02-1).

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

const HANA = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "HANA2026",
  name: "하나은행",
};
const WOORI = {
  id: "22222222-2222-4222-8222-222222222222",
  code: "WOORI2026",
  name: "우리은행",
};

function onGroupSearch() {
  on(
    "GET",
    "admin/coupons/group-search",
    ({ searchParams }: { searchParams: { q: string } }) => ({
      items: [HANA, WOORI].filter((g) => g.code.startsWith(searchParams.q)),
    }),
  );
}

// 필수 칸(쿠폰명, 할인 금액)을 채우고 발행 대상을 고른다.
async function fillWithTarget(option: string) {
  await openDesignated();
  fireEvent.change(screen.getByRole("textbox", { name: "쿠폰명(필수)" }), {
    target: { value: "대상 쿠폰" },
  });
  fireEvent.change(screen.getByRole("spinbutton", { name: "할인 금액" }), {
    target: { value: "2000" },
  });
  fireEvent.click(target().getByRole("radio", { name: option }));
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: label }), {
    target: { value },
  });
}

async function pick(line: string) {
  fireEvent.click(await screen.findByRole("button", { name: line }));
}

function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

async function sentBody() {
  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  return callsTo("POST", "admin/coupons")[0]?.options.json;
}

async function openDesignated() {
  renderCoupons("/admin/coupons/new/designated");
  await screen.findByRole("heading", { name: "지정 발행 쿠폰 정보" });
}

function target() {
  return within(screen.getByRole("group", { name: "발행 대상(필수)" }));
}

test("발행 대상은 전체 고객, 특정 그룹, 특정 고객 중 하나를 고르고 처음은 전체 고객이다", async () => {
  await openDesignated();

  const options = target().getAllByRole("radio");
  expect(options).toHaveLength(3);
  const all = target().getByRole("radio", { name: "전체 고객" });
  const group = target().getByRole("radio", { name: "특정 그룹" });
  const customer = target().getByRole("radio", { name: "특정 고객" });
  expect(all).toBeChecked();

  fireEvent.click(group);
  expect(group).toBeChecked();
  expect(all).not.toBeChecked();

  fireEvent.click(customer);
  expect(customer).toBeChecked();
  expect(group).not.toBeChecked();
});

test("특정 그룹은 검색칸에 글자를 넣어 코드와 기관 이름 줄을 고르고 칩과 + 로 여러 곳을 고른다", async () => {
  onGroupSearch();
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  await fillWithTarget("특정 그룹");

  type("특정 그룹", "HAN");
  await pick("HANA2026 | 하나은행");

  const chips = () => screen.getByRole("list", { name: "고른 그룹" });
  expect(within(chips()).getByText("HANA2026 | 하나은행")).toBeVisible();
  const search = screen.getByRole("searchbox", { name: "특정 그룹" });
  expect(search).toHaveValue("");

  press("그룹 더 고르기");
  expect(search).toHaveFocus();
  type("특정 그룹", "WOOR");
  await pick("WOORI2026 | 우리은행");
  expect(within(chips()).getAllByRole("listitem")).toHaveLength(2);

  press("등록");

  expect(await sentBody()).toMatchObject({
    target_type: "group",
    target_tenant_ids: [HANA.id, WOORI.id],
    target_customer_id: null,
  });
});

test("고른 그룹은 칩에서 지우고, 이미 고른 그룹은 검색 목록에 다시 뜨지 않는다", async () => {
  onGroupSearch();
  await fillWithTarget("특정 그룹");
  type("특정 그룹", "HAN");
  await pick("HANA2026 | 하나은행");

  type("특정 그룹", "HANA");
  await waitFor(() =>
    expect(
      callsTo("GET", "admin/coupons/group-search").at(-1)?.options.searchParams,
    ).toEqual({ q: "HANA" }),
  );
  expect(
    screen.queryByRole("button", { name: "HANA2026 | 하나은행" }),
  ).toBeNull();

  press("HANA2026 | 하나은행 빼기");
  expect(screen.queryByRole("list", { name: "고른 그룹" })).toBeNull();
});

test.each(["등록", "임시저장"])(
  "고른 그룹이 없으면 %s 하지 않고 검색칸을 짚어 알린다",
  async (button) => {
    await fillWithTarget("특정 그룹");

    press(button);

    expect(
      screen.getByRole("searchbox", { name: "특정 그룹" }),
    ).toHaveAccessibleDescription("특정 그룹 항목을 입력해주세요.");
    expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
  },
);

const QA = { id: "u1", name: "QA학생", phone: "010-****-0000" };
const QA2 = { id: "u2", name: "QA학부모", phone: "010-****-1111" };

test("특정 고객은 검색칸에 글자를 넣어 이름과 전화번호 줄에서 한 명만 고른다", async () => {
  on("GET", "admin/coupons/user-search", { items: [QA, QA2] });
  on("POST", "admin/coupons", couponRow);
  vi.spyOn(window, "close").mockImplementation(() => {});
  await fillWithTarget("특정 고객");
  const chosen = () => screen.getByRole("list", { name: "고른 고객" });

  type("특정 고객", "QA");
  await pick("QA학생 | 010-****-0000");
  expect(within(chosen()).getByText("QA학생 | 010-****-0000")).toBeVisible();
  expect(screen.getByRole("searchbox", { name: "특정 고객" })).toHaveValue("");

  // 다른 고객을 고르면 앞서 고른 고객을 바꾼다.
  type("특정 고객", "QA학");
  await pick("QA학부모 | 010-****-1111");
  expect(within(chosen()).getAllByRole("listitem")).toHaveLength(1);
  expect(chosen()).toHaveTextContent("QA학부모 | 010-****-1111");
  expect(screen.queryByRole("button", { name: "그룹 더 고르기" })).toBeNull();

  press("등록");

  expect(await sentBody()).toMatchObject({
    target_type: "customer",
    target_tenant_ids: null,
    target_customer_id: "u2",
  });
});

test("고른 고객이 없으면 등록하지 않고 검색칸을 짚어 알린다", async () => {
  on("GET", "admin/coupons/user-search", { items: [QA] });
  await fillWithTarget("특정 고객");
  type("특정 고객", "QA");
  await pick("QA학생 | 010-****-0000");
  press("QA학생 | 010-****-0000 빼기");
  expect(screen.queryByRole("list", { name: "고른 고객" })).toBeNull();

  press("등록");

  expect(
    screen.getByRole("searchbox", { name: "특정 고객" }),
  ).toHaveAccessibleDescription("특정 고객 항목을 입력해주세요.");
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

// 수정 화면은 등록과 같은 칸이고 저장해 둔 값이 채워져 있다(CPN-04#1.5).
test.each([
  {
    target_type: "group",
    detail: { target_groups: [HANA, WOORI] },
    list: "고른 그룹",
    lines: ["HANA2026 | 하나은행", "WOORI2026 | 우리은행"],
    sent: {
      target_tenant_ids: [HANA.id, WOORI.id],
      target_customer_id: null,
    },
  },
  {
    target_type: "customer",
    detail: { target_customer: QA },
    list: "고른 고객",
    lines: ["QA학생 | 010-****-0000"],
    sent: { target_tenant_ids: null, target_customer_id: "u1" },
  },
])(
  "임시저장한 $target_type 대상은 수정 화면에 고른 채로 뜨고 그대로 저장된다",
  async ({ target_type, detail, list, lines, sent }) => {
    on("GET", "admin/coupons/c1", {
      ...couponRow,
      ...detail,
      grant_type: "granted",
      is_draft: true,
      target_type,
    });
    on("PATCH", "admin/coupons/c1", couponRow);
    vi.spyOn(window, "close").mockImplementation(() => {});
    renderCoupons("/admin/coupons/c1/designated");

    const chips = await screen.findByRole("list", { name: list });
    expect(
      within(chips)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(lines);

    press("등록");

    await waitFor(() =>
      expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(1),
    );
    expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject(
      { target_type, ...sent },
    );
  },
);

// 대상을 고르기 전에 만든 임시저장 쿠폰은 대상이 없어 등록할 때 골라야 한다(CPN-02#10).
test.each(["등록", "임시저장"])(
  "발행 대상이 없는 임시저장 쿠폰은 %s 하지 않고 발행 대상을 짚어 알린다",
  async (button) => {
    on("GET", "admin/coupons/c1", {
      ...couponRow,
      grant_type: "granted",
      is_draft: true,
    });
    renderCoupons("/admin/coupons/c1/designated");
    await screen.findByRole("heading", { name: "지정 발행 쿠폰 정보" });

    press(button);

    expect(
      screen.getByRole("group", { name: "발행 대상(필수)" }),
    ).toHaveAccessibleDescription("발행 대상 항목을 입력해주세요.");
    expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(0);
  },
);
