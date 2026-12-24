import { describe, expect, it, vi } from "vitest";
import { requireAuthMiddleware } from "@/lib/routeMiddleware";
import OrderPaymentTerms from "@/pages/checkout/OrderPaymentTerms";

vi.mock("@/pages/checkout/OrderPaymentTerms", () => ({
  default: () => null,
}));

import homeRoutes from "@/routes/homeRoutes";

describe("homeRoutes", () => {
  it("주문별 동의한 결제 약관 화면은 로그인한 사람만 연다", () => {
    const route = homeRoutes.find(
      (item) => item.path === "/payment-terms/order/:orderId",
    );

    expect(route?.Component).toBe(OrderPaymentTerms);
    expect(route?.middleware).toEqual([requireAuthMiddleware]);
  });
});
