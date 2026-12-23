// 서비스 제공 쿠폰의 관리자 화면(CPN-02#4, CPN-03#4).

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

const serviceRow = {
  ...couponRow,
  title: "학습진단 쿠폰",
  discount_amount: null,
  benefit_type: "service",
  service_program_key: "diagnose",
  service_sessions: 2,
  service_months: 3,
  target_type: "all",
};

const SERVICE_BODY = {
  benefit_type: "service",
  service_program_key: "diagnose",
  service_sessions: 1,
  service_months: 3,
  discount_type: "amount",
  discount_amount: null,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 0,
  scope_type: "all",
  scope_category_keys: [],
  scope_product_ids: [],
  excluded_product_ids: [],
};

beforeEach(() => {
  resetApi();
  on("GET", "admin/coupons", listBody());
  on("POST", "admin/coupons", serviceRow);
  on("PATCH", "admin/coupons/c1", serviceRow);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(window, "close").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

async function open(path: string, heading: string) {
  renderCoupons(path);
  await screen.findByRole("heading", { name: heading });
}

const openDesignated = () =>
  open("/admin/coupons/new/designated", "지정 발행 쿠폰 정보");

function click(role: "button" | "radio", name: string) {
  fireEvent.click(screen.getByRole(role, { name }));
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function pickService(key = "diagnose") {
  click("radio", "서비스 제공");
  change("제공할 서비스", key);
}

async function postedBody() {
  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  return callsTo("POST", "admin/coupons")[0]?.options.json;
}

test("서비스 제공을 고르면 제공할 서비스, 횟수, 이용기간 칸이 보인다 (CPN-02#4.11) (CPN-02#4.12)", async () => {
  await openDesignated();
  click("radio", "서비스 제공");

  const select = screen.getByRole("combobox", { name: "제공할 서비스" });
  expect(
    within(select)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual([
    "선택",
    "학습진단",
    "목표관리",
    "성장설계",
    "수행평가",
    "심화탐구",
    "자기평가",
  ]);
  expect(screen.getByRole("spinbutton", { name: "횟수" })).toBeVisible();
  expect(screen.getByRole("group", { name: "이용기간" })).toBeVisible();
});

test("이용기간은 받은 날부터 N개월 또는 제한 없음이다 (CPN-02#4.13)", async () => {
  await openDesignated();
  change("쿠폰명(필수)", "학습진단 쿠폰");
  click("radio", "전체 고객");
  pickService();
  change("횟수", "1");
  const period = within(screen.getByRole("group", { name: "이용기간" }));
  expect(
    period.getAllByRole("radio").map((r) => r.closest("label")?.textContent),
  ).toEqual(["받은 날부터 N개월", "제한 없음"]);

  click("button", "등록");
  expect(screen.getByText("이용기간 항목을 입력해주세요.")).toBeVisible();

  fireEvent.click(period.getByRole("radio", { name: "제한 없음" }));
  click("button", "등록");
  expect(await postedBody()).toMatchObject({ service_months: null });
});

test("목표관리는 횟수 칸이 없고 이용기간이 필수다 (CPN-02#4.12)", async () => {
  await openDesignated();
  change("쿠폰명(필수)", "목표관리 쿠폰");
  click("radio", "전체 고객");
  pickService("target");

  expect(screen.queryByRole("spinbutton", { name: "횟수" })).toBeNull();
  expect(screen.queryByRole("radio", { name: "제한 없음" })).toBeNull();
  click("button", "등록");
  expect(screen.getByText("이용기간 항목을 입력해주세요.")).toBeVisible();

  change("개월 수", "2");
  click("button", "등록");
  expect(await postedBody()).toMatchObject({
    service_program_key: "target",
    service_sessions: null,
    service_months: 2,
  });
});

test("결제에 쓰는 칸은 숨기고 저장하지 않는다 (CPN-02#4.14)", async () => {
  await openDesignated();
  change("쿠폰명(필수)", "학습진단 쿠폰");
  click("radio", "전체 고객");
  change("최소 주문 금액", "5000");
  pickService();

  expect(screen.queryByRole("spinbutton", { name: "할인 금액" })).toBeNull();
  expect(
    screen.queryByRole("spinbutton", { name: "최소 주문 금액" }),
  ).toBeNull();
  expect(
    screen.queryByRole("radio", { name: "단독으로만 사용 가능" }),
  ).toBeNull();
  expect(screen.queryByRole("group", { name: "쿠폰 적용 범위" })).toBeNull();

  change("횟수", "1");
  change("개월 수", "3");
  click("button", "등록");
  expect(await postedBody()).toMatchObject(SERVICE_BODY);
});

test("자동발급의 서비스 제공은 지정 발행과 같은 칸이고 사용 횟수를 받지 않는다 (CPN-03#4.1) (CPN-03#4.6)", async () => {
  await open("/admin/coupons/new/auto", "자동 발급 쿠폰 정보");
  change("쿠폰명(필수)", "가입 선물");
  const expiry = within(screen.getByRole("group", { name: "사용 기한" }));
  fireEvent.click(expiry.getByRole("radio", { name: "제한 없음" }));
  for (const name of ["비율 할인", "금액 할인", "서비스 제공"])
    expect(screen.getByRole("radio", { name })).toBeEnabled();
  pickService();

  expect(screen.queryByRole("group", { name: "사용 횟수" })).toBeNull();
  change("횟수", "1");
  change("개월 수", "3");
  click("button", "등록");
  expect(await postedBody()).toMatchObject(SERVICE_BODY);
});

test("코드 발행의 서비스 제공은 기관 공용 코드로 만들 수 없다 (CPN-02#4.14)", async () => {
  await open("/admin/coupons/new/code", "코드 발행 쿠폰 정보");
  change("쿠폰명(필수)", "선물 코드");
  click("radio", "기관 공용 코드");
  pickService();
  click("button", "등록");

  expect(
    screen.getByText("서비스 제공은 기관 공용 코드로 만들 수 없어요."),
  ).toBeVisible();
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("임시저장한 서비스 제공 쿠폰은 값을 채워 열고 할인으로 바꾸면 혜택 종류를 보낸다 (CPN-02#4.11)", async () => {
  on("GET", "admin/coupons/c1", { ...serviceRow, is_draft: true });
  renderCoupons("/admin/coupons/c1/designated");
  await screen.findByDisplayValue("학습진단 쿠폰");

  expect(screen.getByRole("radio", { name: "서비스 제공" })).toBeChecked();
  expect(screen.getByRole("spinbutton", { name: "횟수" })).toHaveValue(2);
  expect(screen.getByRole("spinbutton", { name: "개월 수" })).toHaveValue(3);

  click("radio", "금액 할인");
  change("할인 금액", "1000");
  click("button", "등록");
  await waitFor(() =>
    expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(1),
  );
  expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject({
    benefit_type: "discount",
    service_program_key: null,
    service_sessions: null,
    service_months: null,
    discount_amount: 1000,
  });
});

test("수정 화면은 서비스 제공 쿠폰을 결제 칸 없이 저장한다 (CPN-02#4.14)", async () => {
  on("GET", "admin/coupons/c1", serviceRow);
  renderCoupons("/admin/coupons/c1/edit");
  await screen.findByDisplayValue("학습진단 쿠폰");

  expect(screen.getByRole("radio", { name: "서비스 제공" })).toBeChecked();
  expect(screen.queryByRole("spinbutton", { name: "할인 금액" })).toBeNull();
  click("button", "저장");

  await waitFor(() =>
    expect(callsTo("PATCH", "admin/coupons/c1")).toHaveLength(1),
  );
  expect(callsTo("PATCH", "admin/coupons/c1")[0]?.options.json).toMatchObject({
    ...SERVICE_BODY,
    service_sessions: 2,
  });
});

test("목록의 혜택 줄은 서비스 제공이다 (CPN-02#4.14)", async () => {
  on("GET", "admin/coupons", listBody({ items: [serviceRow] }));
  renderCoupons("/admin/coupons");
  await screen.findByText("학습진단 쿠폰");

  expect(screen.getByText("서비스 제공")).toBeVisible();
  expect(screen.queryByText(/이상 구매시/)).toBeNull();
});

test("사용 내역의 주문 없는 줄은 서비스 제공(학생 이름)이다 (CPN-02#4.25)", async () => {
  on("GET", "admin/coupons/c1", serviceRow);
  on("GET", "admin/coupons/c1/redemptions", {
    items: [
      {
        id: 7,
        coupon_id: "c1",
        order_id: null,
        user_id: "u1",
        student_id: "s1",
        student_name: "김학생",
        discount_amount: 0,
        created_at: "2026-08-02T01:00:00Z",
        voided_at: null,
        void_reason: null,
        user: { name: "홍길동", email: "hong@example.com" },
      },
    ],
  });
  renderCoupons("/admin/coupons/c1/history");

  expect(await screen.findByText("서비스 제공(김학생)")).toBeVisible();
});
