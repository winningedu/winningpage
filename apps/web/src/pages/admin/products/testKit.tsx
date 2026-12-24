// 상품 화면 테스트 공용. 실제 라우터와 react-query 안에 그린다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/toast";
import type { AdminProduct, ProductCategory } from "@/pages/admin/products/api";
import ProductAdmin from "@/pages/admin/products/ProductAdmin";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

export const categories: ProductCategory[] = [
  { key: "growth", name: "성장설계", description: "성장 설명" },
  { key: "inquiry", name: "심화탐구", description: null },
  { key: "empty", name: "빈 카테고리", description: null },
];

export function productRow(over: Partial<AdminProduct> = {}): AdminProduct {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    service_key: "growth",
    service_name: "성장설계",
    name: "성장설계 1개월",
    list_price: 75000,
    price: 67500,
    is_recommended: true,
    is_active: true,
    is_orderable: true,
    created_at: "2026-09-14T12:00:00Z",
    badge: null,
    display_starts_on: null,
    display_ends_on: null,
    duration_months: 3,
    session_quota: null,
    validity_days: null,
    base_monthly_price: null,
    program_key: "growth",
    tenant_id: null,
    is_bundle: false,
    components: [],
    ...over,
  };
}

// 성장설계 판매 중 1, 숨김 1, 심화탐구 판매 중 2(묶음 1, 할인 없음 1)
const items: AdminProduct[] = [
  productRow(),
  productRow({
    id: "00000000-0000-4000-8000-000000000002",
    name: "성장설계 3개월",
    is_active: false,
    is_recommended: false,
  }),
  productRow({
    id: "00000000-0000-4000-8000-000000000003",
    service_key: "inquiry",
    service_name: "심화탐구",
    name: "심화탐구 묶음",
    program_key: "inquiry",
    list_price: 10000,
    price: 9000,
    is_bundle: true,
  }),
  productRow({
    id: "00000000-0000-4000-8000-000000000004",
    service_key: "inquiry",
    service_name: "심화탐구",
    name: "심화탐구 단품",
    program_key: "inquiry",
    list_price: 5000,
    price: 5000,
    is_recommended: false,
  }),
];

export function listBody(over: Record<string, unknown> = {}) {
  return { categories, items, ...over };
}

export function renderProducts(
  initialPath = "/admin/products",
  canEdit = true,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: "/admin/products/*", element: <ProductAdmin /> },
      { path: "/admin/other", element: <div>다른 화면</div> },
    ],
    { initialEntries: [initialPath] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <SectionEditAccessProvider value={canEdit}>
        <RouterProvider router={router} />
      </SectionEditAccessProvider>
      <Toaster />
    </QueryClientProvider>,
  );
  return { router, client, ...view };
}
