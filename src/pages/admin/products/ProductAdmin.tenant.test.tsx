// 단일 상품의 노출 범위 소속 선택(PRD-02#6.3). 패키지 화면과 같은 콤보박스를 쓴다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import {
  listBody,
  productRow,
  renderProducts,
} from "@/pages/admin/products/testKit";
import { callsTo, on, resetApi } from "@/pages/admin/shared/fakeApi";

const tenants = {
  items: [
    {
      id: "00000000-0000-4000-8000-0000000000a1",
      code: "HANA2026",
      name: "하나은행",
    },
    {
      id: "00000000-0000-4000-8000-0000000000a2",
      code: "WOORI2026",
      name: "우리은행",
    },
  ],
};

const SINGLE_ID = "00000000-0000-4000-8000-000000000001";
const SINGLE_PATCH = `admin/products/${SINGLE_ID}`;

beforeEach(() => {
  resetApi();
  on("GET", "admin/products", listBody());
  on("GET", "admin/products/tenants", tenants);
});

const input = (label: string) => screen.getByLabelText(label);
const fill = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });
const custom = () => screen.getByRole("checkbox", { name: "커스텀하기" });
const register = () =>
  fireEvent.click(screen.getByRole("button", { name: "등록" }));
const tenantChips = () =>
  Array.from(document.querySelectorAll("[data-tenant-chip]")).map(
    (chip) => chip.textContent,
  );

async function openCreate() {
  const view = renderProducts("/admin/products/new");
  await screen.findByRole("heading", { name: "단일 상품" });
  return view;
}

async function pickTenant(text: string, option: RegExp) {
  const search = screen.getByRole("combobox", { name: "소속" });
  fireEvent.focus(search);
  fireEvent.input(search, { target: { value: text }, inputType: "insertText" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

function fillRequired() {
  fill("카테고리(필수)", "growth");
  fill("상품명(필수)", "[이용권] 위닝 학습진단");
  fireEvent.click(screen.getByRole("radio", { name: "월 입력" }));
  fill("유효기간 숫자", "1");
  fill("정상가(원) (필수)", "18000");
}

describe("단일 상품 노출 범위 소속(PRD-02#6.3)", () => {
  test("PRD-02#6.3 커스텀하기를 켜면 소속 콤보박스가 열리고 고른 소속의 tenant_id 를 등록에 보낸다", async () => {
    on("POST", "admin/products", productRow());
    await openCreate();
    expect(screen.queryByRole("combobox", { name: "소속" })).toBeNull();
    fillRequired();
    fireEvent.click(custom());
    await pickTenant("우리", /WOORI2026/);
    await waitFor(() =>
      expect(tenantChips()).toEqual(["WOORI2026 | 우리은행"]),
    );

    register();

    await waitFor(() =>
      expect(callsTo("POST", "admin/products")).toHaveLength(1),
    );
    expect(callsTo("POST", "admin/products")[0]?.options.json).toMatchObject({
      tenant_id: tenants.items[1]?.id,
    });
  });

  test("PRD-02#6.3 커스텀하기를 켜고 소속을 고르지 않으면 알리고 보내지 않으며 켜지 않으면 tenant_id 는 null 이다", async () => {
    on("POST", "admin/products", productRow());
    await openCreate();
    fillRequired();
    fireEvent.click(custom());

    register();

    expect(await screen.findByText("소속을 선택해주세요.")).toBeVisible();
    expect(callsTo("POST", "admin/products")).toHaveLength(0);

    fireEvent.click(custom());
    register();
    await waitFor(() =>
      expect(callsTo("POST", "admin/products")).toHaveLength(1),
    );
    expect(callsTo("POST", "admin/products")[0]?.options.json).toMatchObject({
      tenant_id: null,
    });
  });

  async function openEdit() {
    on(
      "GET",
      "admin/products",
      listBody({
        items: [
          productRow({
            id: SINGLE_ID,
            base_monthly_price: 30000,
            tenant_id: tenants.items[0]?.id ?? null,
          }),
        ],
      }),
    );
    on("PATCH", SINGLE_PATCH, productRow());
    renderProducts(`/admin/products/${SINGLE_ID}/edit`);
    await screen.findByRole("heading", { name: "단일 상품" });
    await waitFor(() => expect(tenantChips()).toEqual(["HANA2026 | 하나은행"]));
    expect(custom()).toBeChecked();
  }
  const patchedBody = async () => {
    await waitFor(() => expect(callsTo("PATCH", SINGLE_PATCH)).toHaveLength(1));
    return callsTo("PATCH", SINGLE_PATCH)[0]?.options.json;
  };

  test("PRD-02#6.3 수정 화면은 저장된 소속을 칩으로 보이고 그대로 등록하면 같은 tenant_id 를 보낸다", async () => {
    await openEdit();
    register();
    expect(await patchedBody()).toMatchObject({
      tenant_id: tenants.items[0]?.id,
    });
  });

  test("PRD-02#6.3 수정 화면에서 커스텀하기를 끄고 등록하면 tenant_id 를 null 로 보낸다", async () => {
    await openEdit();
    fireEvent.click(custom());
    register();
    expect(await patchedBody()).toMatchObject({ tenant_id: null });
  });
});
