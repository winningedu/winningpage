// 내 소속 계약. GET /api/mypage/tenant(조회), POST /api/mypage/tenant(소속코드로 1회 설정)의 요청, 응답 스키마와 problem code.
// 코드 값은 fn_set_my_tenant 의 errcode(WC071, WC068, WC103, WC100) 와 0행(없는 코드)을 옮긴 것이다.

import { z } from "zod";

export const TENANT_ERROR = {
  /** WC071: 이미 소속이 설정돼 있다(재설정은 어드민 경로 전용). */
  ALREADY_SET: "tenant_already_set",
  /** WC068: 최근 1시간 실패 시도 초과. */
  TOO_MANY_ATTEMPTS: "too_many_tenant_attempts",
  /** WC100: 올해 학적이 다른 기관에 있어 소속만 정할 수 없다. 화면은 옛 화면처럼 일반 실패 문구를 보인다. */
  OTHER_ENROLLMENT: "tenant_other_enrollment",
  /** 0행: 존재하지 않는 소속코드. */
  CODE_NOT_FOUND: "tenant_code_not_found",
} as const;

/** 소속이 없으면 tenant 가 null 이다. */
export const myTenantResponse = z.looseObject({
  tenant: z.looseObject({ name: z.string() }).nullable(),
});

/** 코드 형식 검사는 화면이 하고, 존재 여부는 서버(fn_set_my_tenant)가 판정한다. */
export const setTenantBody = z.object({ code: z.string().min(1) });

export const setTenantResponse = z.looseObject({ name: z.string() });
