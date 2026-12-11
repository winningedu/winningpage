// 자동발급 쿠폰 등록(CPN-03)과 수정(CPN-04#2) 화면.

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
