// 스쿨멘토 가입 라우트의 공통 선검사. 사이트 게이트(404)와 요청 IP(400)는 본문 검증보다 먼저 본다.

import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import { SIGNUP_ERROR } from "@winning/shared/signup/tenant-lookup.js";
import type { Context } from "hono";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { getClientIp } from "#api/_lib/phoneCode.js";
import { siteConfigOrClosed } from "#api/_lib/site.js";

/** 학교 가입이 없는 사이트에서는 이 라우트들이 없는 것처럼 404 를 낸다. */
export function assertSchoolSignup(): void {
  if (!siteConfigOrClosed().features.schoolSignup) {
    throw new ProblemError(
      404,
      "요청한 주소를 찾을 수 없어요.",
      PROBLEM_CODE.NOT_FOUND,
    );
  }
}

/** 오답 횟수 제한이 IP 로 세므로 IP 를 모르면 진행하지 않는다. */
export function requireClientIp(c: Context): string {
  const ip = getClientIp({ headers: nodeHeaders(c) });
  if (!ip) {
    throw new ProblemError(
      400,
      "요청 위치를 확인할 수 없어요.",
      SIGNUP_ERROR.CLIENT_IP_MISSING,
    );
  }
  return ip;
}
