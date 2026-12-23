// 쿠폰 화면의 서버 호출. 요청 타입과 응답 스키마는 서버와 같은 계약(packages/shared/coupon/contract.ts)을 쓰고, 조회는 react-query 키로 묶는다.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type CouponSaveInput,
  couponCodeListSchema,
  couponDetailSchema,
  couponListSchema,
  couponSchema,
  couponScopeOptionsSchema,
  grantListSchema,
  grantResultSchema,
  groupSearchSchema,
  type ReasonInput,
  redemptionListSchema,
  redemptionResultSchema,
  userSearchSchema,
} from "@winning/shared/coupon/contract.js";
import { useEffect } from "react";
import { ApiError, api } from "@/lib/http/client";
import { idempotencyKey } from "@/lib/http/idempotency";
import {
  ADMIN_LOAD_ERROR_TEXT,
  ADMIN_UNKNOWN_ERROR_TEXT,
  TITLE,
} from "@/pages/admin/coupons/copy";
import { toastError } from "@/pages/admin/shared/adminToast";

export type {
  CouponRow,
  FoundUser,
  GrantRow,
  RedemptionRow,
} from "@winning/shared/coupon/contract.js";

export const couponKeys = {
  all: ["admin", "coupons"] as const,
  list: () => [...couponKeys.all, "list"] as const,
  detail: (id: string) => [...couponKeys.all, "detail", id] as const,
  redemptions: (couponId: string) =>
    [...couponKeys.all, "redemptions", couponId] as const,
  codes: (couponId: string) => [...couponKeys.all, "codes", couponId] as const,
  grants: (couponId: string) =>
    [...couponKeys.all, "grants", couponId] as const,
  userSearch: (q: string) => [...couponKeys.all, "user-search", q] as const,
  scopeOptions: () => [...couponKeys.all, "scope-options"] as const,
  groupSearch: (q: string) => [...couponKeys.all, "group-search", q] as const,
};

export function useCouponList() {
  return useQuery({
    queryKey: couponKeys.list(),
    queryFn: ({ signal }) =>
      api.get("admin/coupons", { signal }).json(couponListSchema),
  });
}

/** 적용 범위와 적용 제외 상품에서 고를 대상. 고르는 칸이 열렸을 때만 요청한다. */
export function useScopeOptions(enabled: boolean) {
  return useQuery({
    queryKey: couponKeys.scopeOptions(),
    enabled,
    queryFn: ({ signal }) =>
      api
        .get("admin/coupons/scope-options", { signal })
        .json(couponScopeOptionsSchema),
  });
}

/** 쿠폰 한 건. id 가 없으면 요청하지 않는다. 새로고침과 수정 폼이 늘 서버 값을 보도록 캐시하지 않는다. */
export function useCoupon(id: string | undefined) {
  return useQuery({
    queryKey: couponKeys.detail(id ?? ""),
    enabled: id !== undefined,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api
        .get(`admin/coupons/${encodeURIComponent(id ?? "")}`, { signal })
        .json(couponDetailSchema),
  });
}

/** 쿠폰 하나의 사용 이력. 서버가 최근 200건까지 준다. */
export function useRedemptions(couponId: string) {
  return useQuery({
    queryKey: couponKeys.redemptions(couponId),
    queryFn: ({ signal }) =>
      api
        .get(`admin/coupons/${encodeURIComponent(couponId)}/redemptions`, {
          signal,
        })
        .json(redemptionListSchema),
  });
}

/** 무작위 코드 쿠폰이 만든 코드 전부. */
export function useCouponCodes(couponId: string) {
  return useQuery({
    queryKey: couponKeys.codes(couponId),
    queryFn: ({ signal }) =>
      api
        .get(`admin/coupons/${encodeURIComponent(couponId)}/codes`, { signal })
        .json(couponCodeListSchema),
  });
}

// 돈, 쿠폰을 바꾸는 POST 의 Idempotency-Key. 실패한 같은 요청은 같은 키, 성공 뒤에는 새 키다(@/lib/http/idempotency).
const voidKey = idempotencyKey();
const grantKey = idempotencyKey();
const revokeKey = idempotencyKey();
const createKey = idempotencyKey();

/** 사용 이력 무효화. 이력과 목록의 사용 건수를 다시 받는다. 사유가 비면 키를 뺀다. */
export function useVoidRedemption(couponId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      redemptionId,
      reason,
    }: {
      redemptionId: number;
      reason: string;
    }) => {
      const path = `admin/coupons/redemptions/${redemptionId}/void`;
      const json = (
        reason.trim() ? { reason: reason.trim() } : {}
      ) satisfies ReasonInput;
      const call = voidKey.start(path, json);
      const result = await api
        .post(path, { json, headers: call.headers })
        .json(redemptionResultSchema);
      call.done();
      return result;
    },
    // 내가 무효화했으니 이력과 목록의 사용 건수를 비우고 스켈레톤 뒤에 새로 받는다.
    onSuccess: () =>
      Promise.all([
        queryClient.resetQueries({
          queryKey: couponKeys.redemptions(couponId),
        }),
        queryClient.resetQueries({ queryKey: couponKeys.list() }),
      ]),
  });
}

/** 쿠폰 하나의 발급 목록. 서버가 최근 200건까지 준다. */
export function useGrants(couponId: string) {
  return useQuery({
    queryKey: couponKeys.grants(couponId),
    queryFn: ({ signal }) =>
      api
        .get(`admin/coupons/${encodeURIComponent(couponId)}/grants`, { signal })
        .json(grantListSchema),
  });
}

/** 사용자 검색. q 가 null 이면 아직 검색하지 않은 상태라 요청하지 않는다. */
export function useUserSearch(q: string | null) {
  return useQuery({
    queryKey: couponKeys.userSearch(q ?? ""),
    enabled: q !== null,
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api
        .get("admin/coupons/user-search", {
          searchParams: { q: q ?? "" },
          signal,
        })
        .json(userSearchSchema),
  });
}

/** 특정 그룹 검색. q 가 빈 문자열이면 요청하지 않는다. */
export function useGroupSearch(q: string) {
  return useQuery({
    queryKey: couponKeys.groupSearch(q),
    enabled: q !== "",
    queryFn: ({ signal }) =>
      api
        .get("admin/coupons/group-search", { searchParams: { q }, signal })
        .json(groupSearchSchema),
  });
}

/** 개별 발급. 발급 목록만 비우고 스켈레톤 뒤에 새로 받는다. */
export function useGrantCoupon(couponId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const path = `admin/coupons/${encodeURIComponent(couponId)}/grants`;
      const json = { userId };
      const call = grantKey.start(path, json);
      const result = await api
        .post(path, { json, headers: call.headers })
        .json(grantResultSchema);
      call.done();
      return result;
    },
    onSuccess: () =>
      queryClient.resetQueries({ queryKey: couponKeys.grants(couponId) }),
  });
}

/** 발급 회수. 사유가 비면 키를 뺀다. 발급 목록만 비우고 스켈레톤 뒤에 새로 받는다. */
export function useRevokeGrant(couponId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      grantId,
      reason,
    }: {
      grantId: number;
      reason: string;
    }) => {
      const path = `admin/coupons/grants/${grantId}/revoke`;
      const json = (
        reason.trim() ? { reason: reason.trim() } : {}
      ) satisfies ReasonInput;
      const call = revokeKey.start(path, json);
      const result = await api
        .post(path, { json, headers: call.headers })
        .json(grantResultSchema);
      call.done();
      return result;
    },
    onSuccess: () =>
      queryClient.resetQueries({ queryKey: couponKeys.grants(couponId) }),
  });
}

/** 등록(id 없음)과 수정. 저장하면 목록을 다시 받는다. */
export function useSaveCoupon(id: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CouponSaveInput) => {
      if (id !== undefined) {
        return api
          .patch(`admin/coupons/${encodeURIComponent(id)}`, { json: payload })
          .json(couponSchema);
      }
      const call = createKey.start("admin/coupons", payload);
      const result = await api
        .post("admin/coupons", { json: payload, headers: call.headers })
        .json(couponSchema);
      call.done();
      return result;
    },
    // 내가 저장했으니 옛 목록을 비우고 스켈레톤 뒤에 새로 받는다.
    onSuccess: () => queryClient.resetQueries({ queryKey: couponKeys.list() }),
  });
}

/** 종료하기(CPN-01#14). 쿠폰 id 와 종료 상태가 멱등 키라 Idempotency-Key 는 보내지 않는다. 목록을 다시 받는다. */
export function useEndCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api
        .post(`admin/coupons/${encodeURIComponent(id)}/end`)
        .json(couponSchema),
    onSuccess: () => queryClient.resetQueries({ queryKey: couponKeys.list() }),
  });
}

/** 서버 problem code 를 화면 문구로 바꾼다. 매핑에 없으면 공통 문구다. */
export function mappedErrorText(
  error: unknown,
  texts: Record<string, string>,
): string {
  if (error instanceof ApiError) {
    const text = texts[error.code];
    if (text) return text;
  }
  return ADMIN_UNKNOWN_ERROR_TEXT;
}

/** 조회 실패를 콘솔과 토스트로 알린다. 원문은 화면에 올리지 않는다. */
export function useLoadErrorToast(error: unknown) {
  useEffect(() => {
    if (!error) return;
    console.error(error);
    toastError(`${TITLE} 조회 실패`, ADMIN_LOAD_ERROR_TEXT);
  }, [error]);
}
