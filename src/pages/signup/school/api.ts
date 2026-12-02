// 학교 학생 가입이 서버와 주고받는 호출 모음. 요청, 응답 계약은 shared/signup/*.

import { useMutation } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/http/client";
import { kakaoSignupExit, signUpWithKakao } from "@/lib/kakao/api";
import { PROBLEM_CODE } from "../../../../shared/http/codes.js";
import {
  type SchoolSignupBody,
  schoolStudentResponseSchema,
} from "../../../../shared/signup/school-student.js";
import {
  SIGNUP_ERROR,
  tenantLookupResponseSchema,
} from "../../../../shared/signup/tenant-lookup.js";

type LookupTenantResult =
  | { ok: true; tenant: { id: string; name: string; orgType: string } }
  | { ok: false; reason: "not_found" | "too_many" | "unknown" };

type SchoolSignupResult =
  | { ok: true; linkCode: string | null; tenantName: string | null }
  | { ok: false; code: string; field?: string };

// 카카오 가입은 카카오 쪽 사정으로 가입 폼을 떠나야 하는 실패를 따로 돌려준다.
type KakaoSchoolSignupResult =
  | SchoolSignupResult
  | { ok: false; exit: NonNullable<ReturnType<typeof kakaoSignupExit>> };

async function lookupTenant(code: string): Promise<LookupTenantResult> {
  try {
    const found = await api
      .post("signup/tenant-lookup", { json: { code } })
      .json(tenantLookupResponseSchema);
    return {
      ok: true,
      tenant: { id: found.tenantId, name: found.name, orgType: found.orgType },
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === SIGNUP_ERROR.TENANT_NOT_FOUND) {
        return { ok: false, reason: "not_found" };
      }
      if (error.code === SIGNUP_ERROR.WC068) {
        return { ok: false, reason: "too_many" };
      }
    }
    return { ok: false, reason: "unknown" };
  }
}

// 서버가 칸 이름을 싣는 길은 둘이다. 본문 검증 실패는 errors[0].path 의 첫 마디, 도메인 검사는 problem 의 field 다.
function failedField(error: ApiError): string | undefined {
  const field = error.problem?.field;
  if (typeof field === "string") return field;
  return error.problem?.errors?.[0]?.path.split(".")[0];
}

// 이메일 인증을 마친 브라우저 세션의 토큰은 api 클라이언트가 Authorization 으로 싣는다.
async function submitSchoolSignup(
  body: SchoolSignupBody,
): Promise<SchoolSignupResult> {
  try {
    const created = await api
      .post("signup/school-student", { json: body })
      .json(schoolStudentResponseSchema);
    return {
      ok: true,
      linkCode: created.linkCode,
      tenantName: created.tenantName,
    };
  } catch (error) {
    return failedSubmit(error);
  }
}

// 이메일 가입과 카카오 가입이 같은 코드와 칸으로 실패를 돌려주도록 한 곳에서 바꾼다.
function failedSubmit(error: unknown): SchoolSignupResult {
  // problem 이 아닌 응답과 연결 실패에는 서버가 정한 코드가 없다.
  if (!(error instanceof ApiError) || !error.problem) {
    return { ok: false, code: "UNKNOWN" };
  }
  const field = failedField(error);
  return {
    ok: false,
    code:
      error.code === PROBLEM_CODE.VALIDATION_FAILED ? "VALIDATION" : error.code,
    ...(field !== undefined && { field }),
  };
}

// 카카오 가입은 계정을 만들고 학교 가입까지 한 요청으로 마친다. 보내기 전에는 계정이 없다.
async function submitKakaoSchoolSignup(
  student: SchoolSignupBody,
): Promise<KakaoSchoolSignupResult> {
  try {
    const created = await signUpWithKakao({ kind: "school-student", student });
    return { ok: true, ...created };
  } catch (error) {
    const exit = kakaoSignupExit(error);
    return exit ? { ok: false, exit } : failedSubmit(error);
  }
}

export function useLookupTenant() {
  return useMutation({ mutationFn: lookupTenant });
}

export function useSubmitSchoolSignup() {
  return useMutation({ mutationFn: submitSchoolSignup });
}

export function useSubmitKakaoSchoolSignup() {
  return useMutation({ mutationFn: submitKakaoSchoolSignup });
}
