// 단일 상품 수정 화면(PRD-03). 저장 값을 채운 칸, 고친 값의 저장, 뒤로가기, 없는 상품 안내를 확인한다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import {
  listBody,
  productRow,
  renderProducts,
} from "@/pages/admin/products/testKit";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

const SINGLE = "/admin/products/00000000-0000-4000-8000-000000000001/edit";
const SINGLE_PATCH = "admin/products/00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
});

// 한 상품만 담긴 목록으로 수정 화면을 연다.
function openEdit(over: Parameters<typeof productRow>[0] = {}) {
  on("GET", "admin/products", listBody({ items: [productRow(over)] }));
  return renderProducts(SINGLE);
}

const field = (label: string) => screen.getByLabelText(label);

const SAVED = {
  name: "성장설계 3개월권",
  badge: "10% 할인",
  display_starts_on: "2026-12-01",
  display_ends_on: "2026-12-31",
  duration_months: 3,
  session_quota: 6,
  validity_days: null,
  list_price: 75000,
  price: 67500,
  base_monthly_price: 30000,
  is_active: false,
  is_orderable: false,
};

// PRD-03#2.1, #2.2: 등록 화면과 같은 칸에 저장된 값을 채워 연다.
test("등록 화면과 같은 칸에 저장된 값을 채워 연다", async () => {
  openEdit(SAVED);
  await screen.findByRole("heading", { name: "단일 상품" });

  expect(field("상품명(필수)")).toHaveValue("성장설계 3개월권");
  expect(field("상품 간단 설명")).toHaveValue("10% 할인");
  expect(field("시작 일자")).toHaveValue("2026-12-01");
  expect(field("마감 일자")).toHaveValue("2026-12-31");
  expect(screen.getByRole("radio", { name: "월 입력" })).toBeChecked();
  expect(field("유효기간 숫자")).toHaveValue(3);
  expect(
    screen.getByRole("radio", { name: "사용 가능 횟수 입력" }),
  ).toBeChecked();
  expect(field("사용 가능 횟수 숫자")).toHaveValue(6);
  expect(field("정상가(원) (필수)")).toHaveValue(75000);
  expect(field("할인율(%)")).toHaveValue(10);
  expect(field("기준 월 정가(원)")).toHaveValue(30000);
  expect(field("판매가격 (자동 필수입력되도록)")).toHaveValue("67500");
  expect(field("상태 (판매 중이 기본)")).toHaveValue("hidden");
});

// PRD-03#4.1: 카테고리는 등록 화면과 같은 드롭다운이다. 옮기기는 정해지지 않아 바꾸지 못한다.
test("카테고리는 지금 카테고리를 고른 드롭다운이고 바꿀 수 없다", async () => {
  openEdit();
  const category = await screen.findByLabelText("카테고리(필수)");
  expect(category).toHaveValue("growth");
  expect(category).toBeDisabled();
  expect(screen.getByRole("option", { name: "심화탐구" })).toBeInTheDocument();
});

// PRD-03#2.2: 안내 문구는 칸이 비었을 때만 보이고 등록 화면의 처음 값은 쓰지 않는다.
test("저장 값이 없는 칸은 비워 두고 처음 값을 넣지 않는다", async () => {
  openEdit({ duration_months: null, price: 75000 });
  await screen.findByRole("heading", { name: "단일 상품" });

  expect(field("상품 간단 설명")).toHaveValue("");
  expect(field("상품 간단 설명")).toHaveAttribute(
    "placeholder",
    "설명을 작성해주세요(10% 할인 등)",
  );
  expect(field("할인율(%)")).toHaveValue(null);
  expect(screen.getByRole("radio", { name: "일자 입력" })).not.toBeChecked();
  expect(screen.getByRole("radio", { name: "월 입력" })).not.toBeChecked();
});

test("제목은 단일 상품이고 추천배지는 라디오 그룹이며 저장된 값이 선택돼 있다", async () => {
  renderProducts(SINGLE);
  expect(
    await screen.findByRole("heading", { name: "단일 상품" }),
  ).toBeVisible();
  const group = screen.getByRole("radiogroup", { name: "추천배지" });
  expect(group).toBeVisible();
  expect(screen.getByRole("radio", { name: "ON" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(screen.getByRole("radio", { name: "OFF" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

test("OFF 를 누르면 선택만 바뀌고 요청은 하지 않는다", async () => {
  renderProducts(SINGLE);
  fireEvent.click(await screen.findByRole("radio", { name: "OFF" }));
  expect(screen.getByRole("radio", { name: "OFF" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(screen.getByRole("radio", { name: "ON" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(0);
});

test("등록은 고른 값을 PATCH 로 보내고 알림, 목록 재조회 뒤 목록으로 돌아간다", async () => {
  on("PATCH", SINGLE_PATCH, productRow({ is_recommended: false }));
  const { router } = openEdit({ base_monthly_price: 30000 });
  fireEvent.click(await screen.findByRole("radio", { name: "OFF" }));
  fireEvent.click(screen.getByRole("button", { name: "등록" }));

  await waitFor(() => expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(1));
  // 가격과 이용 조건을 고치지 않았으면 null 로 보내 저장 값을 둔다.
  expect(callsTo("PATCH", SINGLE_PATCH)[0]?.options.json).toEqual({
    name: "성장설계 1개월",
    summary: "",
    status: "selling",
    is_recommended: false,
    display_starts_on: null,
    display_ends_on: null,
    base_monthly_price: 30000,
    tenant_id: null,
    pricing: null,
    terms: null,
  });
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/products"),
  );
  expect(await screen.findByText("저장 완료")).toBeVisible();
  await waitFor(() =>
    expect(callsTo("GET", "admin/products").length).toBeGreaterThanOrEqual(2),
  );
});

test("저장이 실패하면 알림을 띄우고 이 화면에 남는다", async () => {
  on("PATCH", SINGLE_PATCH, () => {
    throw new FakeApiError(500, "INTERNAL");
  });
  const { router } = openEdit({ base_monthly_price: 30000 });
  fireEvent.click(await screen.findByRole("button", { name: "등록" }));

  expect((await screen.findAllByText("상품 저장 실패")).length).toBeGreaterThan(
    0,
  );
  expect(router.state.location.pathname).toBe(SINGLE);
});

test("뒤로가기는 저장하지 않고 목록으로 돌아간다", async () => {
  const { router } = renderProducts(SINGLE);
  fireEvent.click(await screen.findByRole("radio", { name: "OFF" }));
  fireEvent.click(screen.getByRole("button", { name: "뒤로가기" }));

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/admin/products"),
  );
  expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(0);
});

test("view 권한이면 등록 버튼이 없고 뒤로가기는 남는다", async () => {
  renderProducts(SINGLE, false);
  await screen.findByRole("heading", { name: "단일 상품" });
  expect(screen.queryByRole("button", { name: "등록" })).toBeNull();
  expect(screen.getByRole("button", { name: "뒤로가기" })).toBeVisible();
  expect(screen.getByRole("radio", { name: "OFF" })).toBeDisabled();
});

test("없는 상품 주소는 안내 문구와 목록 링크를 보인다", async () => {
  renderProducts("/admin/products/00000000-0000-4000-8000-0000000000ff/edit");
  expect(
    await screen.findByText("수정할 수 있는 상품이 아니에요."),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "목록으로" })).toHaveAttribute(
    "href",
    "/admin/products",
  );
  expect(screen.queryByRole("radiogroup")).toBeNull();
});

test("장기이용 할인 상품에 기준 월 정가가 없으면 적으라고 알리고 저장하지 않는다", async () => {
  openEdit({ base_monthly_price: null });
  fireEvent.click(await screen.findByRole("button", { name: "등록" }));

  expect(
    await screen.findByText("기준 월 정가를 작성해주세요."),
  ).toBeInTheDocument();
  expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(0);
});

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "등록" }));
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });

async function patchedBody() {
  await waitFor(() => expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(1));
  return callsTo("PATCH", SINGLE_PATCH)[0]?.options.json;
}

// PRD-01#12.6: 판매를 멈출 때는 상태를 숨김으로 바꾼다.
test("상태를 숨김으로 바꿔 등록하면 숨김 상태를 보낸다", async () => {
  openEdit({ base_monthly_price: 30000 });
  await screen.findByRole("heading", { name: "단일 상품" });
  type("상태 (판매 중이 기본)", "hidden");
  save();

  expect(await patchedBody()).toMatchObject({ status: "hidden" });
});

// 저장된 판매가가 정수 할인율로 나오지 않아도, 가격을 고치지 않으면 바꾸지 않는다.
test("가격과 이용 조건을 고치지 않으면 저장된 판매가를 보이고 그대로 둔다", async () => {
  openEdit({
    duration_months: null,
    validity_days: 90,
    list_price: 3500,
    price: 3000,
  });
  await screen.findByRole("heading", { name: "단일 상품" });
  expect(field("판매가격 (자동 필수입력되도록)")).toHaveValue("3000");
  expect(field("유효기간 숫자")).toHaveValue(90);
  type("상품명(필수)", "이름만 바꿈");
  save();

  expect(await patchedBody()).toMatchObject({
    name: "이름만 바꿈",
    pricing: null,
    terms: null,
  });
});

test("정상가를 고치면 판매가를 다시 계산해 보이고 가격을 보낸다", async () => {
  openEdit({ base_monthly_price: 30000 });
  await screen.findByRole("heading", { name: "단일 상품" });
  type("정상가(원) (필수)", "80000");
  expect(field("판매가격 (자동 필수입력되도록)")).toHaveValue("72000");
  save();

  expect(await patchedBody()).toMatchObject({
    pricing: { list_price: 80000, discount_rate: 10 },
    terms: null,
  });
});

test("횟수를 고치면 유효기간과 횟수를 함께 보낸다", async () => {
  openEdit({ base_monthly_price: 30000, session_quota: 6 });
  await screen.findByRole("heading", { name: "단일 상품" });
  type("사용 가능 횟수 숫자", "8");
  save();

  expect(await patchedBody()).toMatchObject({
    pricing: null,
    terms: { validity: { unit: "month", value: 3 }, session_quota: 8 },
  });
});

// PRD-03#3.1: 지금 고른 값은 색칠한 칸으로 보인다.
test("추천배지는 지금 고른 칸만 색칠해 보인다", async () => {
  openEdit({ is_recommended: false });
  const off = await screen.findByRole("radio", { name: "OFF" });
  const on = screen.getByRole("radio", { name: "ON" });
  expect(off).toHaveClass("bg-primary");
  expect(on).not.toHaveClass("bg-primary");

  fireEvent.click(on);

  expect(on).toHaveClass("bg-primary");
  expect(off).not.toHaveClass("bg-primary");
});

// PRD-02#5.3: 저장된 전용 소속을 채워 열고, 커스텀하기를 끄면 전체 노출로 되돌린다.
test("저장된 소속을 채워 열고 커스텀하기를 끄면 전체 노출로 되돌려 보낸다", async () => {
  const tenant = {
    id: "00000000-0000-4000-8000-0000000000a1",
    code: "HANA2026",
    name: "하나은행",
  };
  on("GET", "admin/products/tenants", { items: [tenant] });
  on("PATCH", SINGLE_PATCH, productRow());
  openEdit({ tenant_id: tenant.id, base_monthly_price: 30000 });
  const custom = await screen.findByRole("checkbox", { name: "커스텀하기" });
  expect(custom).toBeChecked();
  expect(
    await screen.findByRole("button", { name: "HANA2026 | 하나은행 지우기" }),
  ).toBeVisible();

  fireEvent.click(custom);
  fireEvent.click(screen.getByRole("button", { name: "등록" }));

  await waitFor(() => expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(1));
  expect(callsTo("PATCH", SINGLE_PATCH)[0]?.options.json).toMatchObject({
    tenant_id: null,
  });
});
