// 마이페이지 서버 호출(/api/mypage/*)의 react-query 훅. 응답은 packages/shared/mypage 의 zod 스키마로 읽는다.
// 쓰기(저장, 재발급, 소속 설정, 연결, 해제)는 useMutation 이고, 호출한 화면이 isPending 으로 버튼을 막는다.

import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { childrenResponse } from "@winning/shared/mypage/children.js";
import {
  linkCodeResponse,
  reissueLinkCodeResponse,
} from "@winning/shared/mypage/link-code.js";
import {
  requestParentLinkResponse,
  revokeParentLinkResponse,
} from "@winning/shared/mypage/parent-link.js";
import {
  myProfileResponse,
  type updateProfileBody,
  updateProfileResponse,
} from "@winning/shared/mypage/profile.js";
import {
  type claimServiceCouponBody,
  claimServiceCouponResponse,
  myServiceCouponsResponse,
} from "@winning/shared/mypage/service-coupons.js";
import { studentParentResponse } from "@winning/shared/mypage/student-parent.js";
import {
  myTenantResponse,
  setTenantResponse,
} from "@winning/shared/mypage/tenant.js";
import type { z } from "zod";
import { api } from "@/lib/http/client";

const KEYS = {
  profile: ["mypage", "profile"],
  studentParent: ["mypage", "student-parent"],
  linkCode: ["mypage", "link-code"],
  tenant: ["mypage", "tenant"],
  children: ["mypage", "children"],
  serviceCoupons: ["mypage", "service-coupons"],
} as const;

/** 받을 수 있는 서비스 제공 쿠폰(쿠폰과 학생마다 한 줄). */
export function useServiceCoupons() {
  return useQuery({
    queryKey: KEYS.serviceCoupons,
    queryFn: ({ signal }) =>
      api
        .get("mypage/service-coupons", { signal })
        .json(myServiceCouponsResponse),
  });
}

/** 쿠폰 id 또는 코드로 받는다. 성공과 거절 모두 목록을 다시 읽는다(소진, 종료가 그새 생길 수 있다). */
export function useClaimServiceCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (json: z.input<typeof claimServiceCouponBody>) =>
      api
        .post("mypage/service-coupons/claim", { json })
        .json(claimServiceCouponResponse),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: KEYS.serviceCoupons }),
  });
}

/** 본인 프로필 읽기. 훅이 아닌 곳(회원 유형 판정, 데모 진입)은 queryClient.fetchQuery 로 같은 옵션을 쓴다. */
export function myProfileQuery() {
  return queryOptions({
    queryKey: KEYS.profile,
    queryFn: ({ signal }) =>
      api.get("mypage/profile", { signal }).json(myProfileResponse),
  });
}

/** 본인 프로필. 화면이 처음 한 번 읽어 상태에 채우므로 창 포커스로 다시 읽지 않는다. */
export function useMyProfile(enabled = true) {
  return useQuery({
    ...myProfileQuery(),
    enabled,
    refetchOnWindowFocus: false,
  });
}

/** 저장한 칸만 바꿔 캐시의 프로필에 합친다(다시 읽지 않는다). */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (json: z.input<typeof updateProfileBody>) =>
      api.patch("mypage/profile", { json }).json(updateProfileResponse),
    onSuccess: (saved) => {
      queryClient.setQueryData(
        KEYS.profile,
        (old: z.output<typeof myProfileResponse> | undefined) =>
          old === undefined ? old : Object.assign({}, old, saved),
      );
    },
  });
}

export function useStudentParent(enabled: boolean) {
  return useQuery({
    queryKey: KEYS.studentParent,
    queryFn: ({ signal }) =>
      api.get("mypage/student-parent", { signal }).json(studentParentResponse),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useLinkCode(enabled: boolean) {
  return useQuery({
    queryKey: KEYS.linkCode,
    queryFn: ({ signal }) =>
      api.get("mypage/link-code", { signal }).json(linkCodeResponse),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useReissueLinkCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post("mypage/link-code").json(reissueLinkCodeResponse),
    onSuccess: ({ code }) => {
      queryClient.setQueryData(KEYS.linkCode, { code });
    },
  });
}

/** 내 소속 읽기. 훅이 아닌 곳(헤더 계정 상태)은 queryClient.fetchQuery 로 같은 옵션을 쓴다. */
export function myTenantQuery() {
  return queryOptions({
    queryKey: KEYS.tenant,
    queryFn: ({ signal }) =>
      api.get("mypage/tenant", { signal }).json(myTenantResponse),
  });
}

export function useMyTenant(enabled: boolean) {
  return useQuery({
    ...myTenantQuery(),
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useSetTenant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      api.post("mypage/tenant", { json: { code } }).json(setTenantResponse),
    onSuccess: ({ name }) => {
      queryClient.setQueryData(KEYS.tenant, { tenant: { name } });
    },
  });
}

/** 다른 경로(소속코드 가입 모달 등)가 소속을 바꿨을 때 서버 값을 다시 읽게 한다. */
export function useRefreshMyTenant() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: KEYS.tenant });
}

/** 학부모 화면 셋(자녀 목록, 성장 리포트, 학습진단 리포트)이 같은 응답으로 "승인된 자녀인가"를 판정한다. */
export function useMyChildren(enabled = true) {
  return useQuery({
    queryKey: KEYS.children,
    queryFn: ({ signal }) =>
      api.get("mypage/children", { signal }).json(childrenResponse),
    enabled,
    refetchOnWindowFocus: false,
  });
}

/**
 * 학부모 리포트 화면의 열람 게이트. 이 학생이 내 승인된 자녀면 그 행, 아니면 null, 읽는 중이면 undefined.
 * 읽기에 실패해도 null 이다(화면은 권한 없음 안내를 보여 준다).
 */
export function useApprovedChild(studentId: string | undefined) {
  const query = useMyChildren();
  if (query.isPending) return undefined;
  if (query.isError) return null;
  return (
    query.data.items.find(
      (row) =>
        row.student_profile_id === studentId && row.link_status === "approved",
    ) ?? null
  );
}

export function useRequestParentLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) =>
      api
        .post("mypage/parent-link", { json: { code } })
        .json(requestParentLinkResponse),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.children }),
  });
}

/** 학생의 학부모 연결 해제와 학부모의 자녀 삭제가 같은 호출이다. */
export function useRevokeParentLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (linkId: string) =>
      api.delete(`mypage/parent-link/${linkId}`).json(revokeParentLinkResponse),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: KEYS.children }),
        queryClient.invalidateQueries({ queryKey: KEYS.studentParent }),
      ]),
  });
}
