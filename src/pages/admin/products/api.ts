// 상품 관리 화면의 서버 호출. 요청 타입과 응답 스키마는 서버와 같은 계약(packages/shared/products/contract.ts)을 쓰고, 조회는 react-query 키로 묶는다.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  adminProductSchema,
  type categoryCreateBody,
  type categoryUpdateBody,
  type packageCreateBody,
  type packageUpdateBody,
  productCategorySchema,
  type productCreateBody,
  productListSchema,
  type productOrderBody,
  productOrderSchema,
  type productUpdateBody,
  tenantOptionListSchema,
} from "@winning/shared/products/contract.js";
import { useEffect } from "react";
import type { z } from "zod";
import { api } from "@/lib/http/client";
import { toastError } from "@/pages/admin/shared/adminToast";

export type AdminProduct = z.output<typeof adminProductSchema>;
export type TenantOption = z.output<
  typeof tenantOptionListSchema
>["items"][number];
export type ProductCategory = z.output<typeof productCategorySchema>;
export type ProductOrder = z.output<typeof productOrderSchema>;
type ProductOrderInput = z.input<typeof productOrderBody>;
type CategoryCreateInput = z.input<typeof categoryCreateBody>;
type CategoryUpdateInput = z.input<typeof categoryUpdateBody>;
type ProductUpdateInput = z.input<typeof productUpdateBody>;
type ProductCreateInput = z.input<typeof productCreateBody>;
type PackageCreateInput = z.input<typeof packageCreateBody>;
type PackageUpdateInput = z.input<typeof packageUpdateBody>;

const productKeys = {
  all: ["admin", "products"] as const,
  list: () => [...productKeys.all, "list"] as const,
  order: () => [...productKeys.all, "order"] as const,
};

export function useProductList() {
  return useQuery({
    queryKey: productKeys.list(),
    queryFn: ({ signal }) =>
      api.get("admin/products", { signal }).json(productListSchema),
  });
}

/** 노출 순서 창의 내용. 고치는 동안 바뀌지 않게 창을 열 때 한 번만 읽고, 닫으면 버려 다음에 새로 읽는다. */
export function useProductOrder() {
  return useQuery({
    queryKey: productKeys.order(),
    queryFn: ({ signal }) =>
      api.get("admin/products/order", { signal }).json(productOrderSchema),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
}

/** 노출 순서 저장. 그사이 보이는 상품이 바뀌었으면 서버가 409 PRODUCT_ORDER_STALE 을 돌려준다. */
export function useSaveProductOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ProductOrderInput) => {
      await api.put("admin/products/order", { json: payload });
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productKeys.list() }),
  });
}

/** 노출 범위에서 고르는 소속 목록. 읽기만 한다. */
export function useTenantOptions(enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...productKeys.all, "tenants"] as const,
    queryFn: ({ signal }) =>
      api
        .get("admin/products/tenants", { signal })
        .json(tenantOptionListSchema),
  });
}

/** 카테고리 추가. 이름이 겹치면 서버가 409 PRODUCT_CATEGORY_DUPLICATE 를 돌려준다. */
export function useCreateCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CategoryCreateInput) =>
      api
        .post("admin/products/categories", { json: payload })
        .json(productCategorySchema),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productKeys.list() }),
  });
}

/** 기존 카테고리의 설명 수정. 이름은 바꾸지 않는다. */
export function useUpdateCategory(key: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CategoryUpdateInput) =>
      api
        .patch(`admin/products/categories/${encodeURIComponent(key)}`, {
          json: payload,
        })
        .json(productCategorySchema),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productKeys.list() }),
  });
}

/** 단일 상품 등록. 본문의 id 가 같으면 서버가 상품을 하나만 만든다. */
export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ProductCreateInput) =>
      api.post("admin/products", { json: payload }).json(adminProductSchema),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productKeys.list() }),
  });
}

/** 패키지 상품 등록. 본문의 id 가 같으면 서버가 상품을 하나만 만든다. */
export function useCreatePackage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: PackageCreateInput) =>
      api
        .post("admin/products/packages", { json: payload })
        .json(adminProductSchema),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productKeys.list() }),
  });
}

/** 패키지 상품 수정. 카테고리는 바꾸지 않는다. */
export function useUpdatePackage(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: PackageUpdateInput) =>
      api
        .patch(`admin/products/packages/${encodeURIComponent(id)}`, {
          json: payload,
        })
        .json(adminProductSchema),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productKeys.list() }),
  });
}

/** 단일 상품 수정. pricing, terms 가 null 이면 서버가 저장 값을 둔다. */
export function useUpdateProduct(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ProductUpdateInput) =>
      api
        .patch(`admin/products/${encodeURIComponent(id)}`, { json: payload })
        .json(adminProductSchema),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: productKeys.list() }),
  });
}

/** 조회 실패를 콘솔과 토스트로 알린다. 원문은 화면에 올리지 않는다. */
export function useLoadErrorToast(error: unknown) {
  useEffect(() => {
    if (!error) return;
    console.error(error);
    toastError("상품 목록 조회 실패", "목록을 불러오지 못했어요.");
  }, [error]);
}
