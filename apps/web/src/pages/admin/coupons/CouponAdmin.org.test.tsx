// 코드 발행 쿠폰의 기관 공용 코드 등록 칸(CPN-05#5).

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

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  resetApi();
  on(
    "GET",
    "admin/coupons",
    listBody({
      tenants: [
        { id: TENANT_A, name: "가나다 학원" },
        { id: TENANT_B, name: "라마바 학원" },
      ],
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(window, "close").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

function setField(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

async function openOrgCoupon() {
  renderCoupons("/admin/coupons/new/code");
  await screen.findByRole("heading", { name: "코드 발행 쿠폰 정보" });
  setField("쿠폰명(필수)", "기관 쿠폰");
  setField("할인 금액", "3000");
  fireEvent.click(screen.getByRole("radio", { name: "기관 공용 코드" }));
}

const rows = () =>
  screen.getAllByRole("group", { name: /^기관 공용 코드 \d+$/ });

test("CPN-05#5.1 CPN-05#5.2 CPN-05#5.3 기관 공용 코드를 고르면 기관과 코드와 기관별 한도 줄을 넣어 등록한다", async () => {
  on("POST", "admin/coupons", couponRow);
  await openOrgCoupon();

  await screen.findAllByRole("option", { name: "가나다 학원" });
  const first = within(rows()[0] as HTMLElement);
  fireEvent.change(first.getByLabelText("기관"), {
    target: { value: TENANT_A },
  });
  fireEvent.change(first.getByLabelText("공용 코드"), {
    target: { value: "kaya2027" },
  });
  fireEvent.change(first.getByLabelText("기관별 한도"), {
    target: { value: "30" },
  });
  press("기관 추가");
  const second = within(rows()[1] as HTMLElement);
  fireEvent.change(second.getByLabelText("기관"), {
    target: { value: TENANT_B },
  });
  fireEvent.change(second.getByLabelText("공용 코드"), {
    target: { value: "RAMA2027" },
  });
  expect(second.getByLabelText("기관별 한도")).toHaveAttribute(
    "placeholder",
    "무제한",
  );
  setField("총 발행 수량", "100");

  press("등록");

  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  const body = callsTo("POST", "admin/coupons")[0]?.options.json;
  expect(body).toMatchObject({
    code_shape: "org",
    code: null,
    tenant_id: null,
    max_redemptions: 100,
    org_codes: [
      { tenant_id: TENANT_A, code: "kaya2027", max_redemptions: 30 },
      { tenant_id: TENANT_B, code: "RAMA2027", max_redemptions: null },
    ],
  });
  expect(screen.queryByLabelText("소속")).toBeNull();
});
test("CPN-05#5.6 줄을 비운 채 등록하면 저장하지 않고 줄 아래에 알린다", async () => {
  await openOrgCoupon();

  press("등록");

  expect(await screen.findByText("기관을 골라 주세요.")).toBeVisible();
  expect(screen.getByText("코드를 넣어 주세요.")).toBeVisible();
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("CPN-05#5.6 기관별 한도가 총 발행 수량보다 크면 그 줄 아래에 알린다", async () => {
  await openOrgCoupon();
  await screen.findAllByRole("option", { name: "가나다 학원" });
  const first = within(rows()[0] as HTMLElement);
  fireEvent.change(first.getByLabelText("기관"), {
    target: { value: TENANT_A },
  });
  fireEvent.change(first.getByLabelText("공용 코드"), {
    target: { value: "KAYA" },
  });
  fireEvent.change(first.getByLabelText("기관별 한도"), {
    target: { value: "30" },
  });
  setField("총 발행 수량", "20");

  press("등록");

  expect(
    await screen.findByText("기관별 한도는 총 발행 수량(20)보다 클 수 없어요."),
  ).toBeVisible();
  expect(callsTo("POST", "admin/coupons")).toHaveLength(0);
});

test("CPN-05#5.6 임시저장은 줄이 비어도 저장한다", async () => {
  on("POST", "admin/coupons", couponRow);
  await openOrgCoupon();

  press("임시저장");

  await waitFor(() => expect(callsTo("POST", "admin/coupons")).toHaveLength(1));
  expect(callsTo("POST", "admin/coupons")[0]?.options.json).toMatchObject({
    code_shape: "org",
    is_draft: true,
  });
});

test("CPN-05#5.7 임시저장한 기관 공용 코드 쿠폰을 열면 저장한 줄을 채워 보여 준다", async () => {
  on("GET", "admin/coupons/c1", {
    ...couponRow,
    is_draft: true,
    code_shape: "org",
    org_codes: [{ tenant_id: TENANT_A, code: "KAYA", max_redemptions: 30 }],
  });
  renderCoupons("/admin/coupons/c1/code");

  const first = within(
    (
      await screen.findAllByRole("group", { name: /^기관 공용 코드 \d+$/ })
    )[0] as HTMLElement,
  );
  expect(first.getByLabelText("공용 코드")).toHaveValue("KAYA");
  expect(first.getByLabelText("기관별 한도")).toHaveValue("30");
  expect(screen.getByRole("radio", { name: "기관 공용 코드" })).toBeChecked();
});
