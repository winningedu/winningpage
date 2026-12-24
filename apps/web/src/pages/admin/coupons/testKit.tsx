// 쿠폰 화면 테스트 공용. 실제 라우터와 react-query 안에 그린다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/toast";
import CouponAdmin from "@/pages/admin/coupons/CouponAdmin";
import { ConfirmAdminHost } from "@/pages/admin/shared/confirmAdmin";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

export const couponRow = {
  id: "c1",
  slug: "gift-1",
  title: "선물 쿠폰",
  discount_type: "amount",
  discount_amount: 1000,
  discount_rate: null,
  max_discount_amount: null,
  min_amount: 0,
  valid_from: null,
  valid_until: null,
  max_uses_per_user: 1,
  max_redemptions: null,
  stackable: false,
  grant_type: "granted",
  grant_on_signup: false,
  grant_on_first_order: false,
  grant_after_30_days: false,
  valid_days: null,
  no_expiry: false,
  is_active: true,
  is_draft: false,
  ended_at: null,
  tenant_id: null,
  scope_type: "all",
  scope_category_keys: [],
  scope_product_ids: [],
  excluded_product_ids: [],
  target_type: null,
  target_tenant_ids: null,
  code: null,
  created_at: "2026-08-01T00:00:00Z",
};

export function listBody(over: Record<string, unknown> = {}) {
  return {
    items: [couponRow],
    redemptionStats: { byCoupon: {}, truncated: false },
    grantedCouponIds: [],
    tenants: [],
    ...over,
  };
}

export function renderCoupons(initialPath = "/admin/coupons", canEdit = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: "/admin/coupons/*", element: <CouponAdmin /> },
      { path: "/admin/other", element: <div>다른 화면</div> },
    ],
    { initialEntries: [initialPath] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <SectionEditAccessProvider value={canEdit}>
        <RouterProvider router={router} />
      </SectionEditAccessProvider>
      <ConfirmAdminHost />
      <Toaster />
    </QueryClientProvider>,
  );
  return { router, client, ...view };
}
