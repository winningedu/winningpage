// 지정 발행 쿠폰의 발행 대상(CPN-02#3, CPN-02-1).

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/coupons/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import { on, resetApi } from "@/pages/admin/coupons/fakeApi";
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
