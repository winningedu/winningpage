/**
 * 학습진단 유료 게이팅 — 프런트 모듈. 판정 정본은 서버(apps/api/_routes/diagnosis/access.ts,
 * apps/api/_routes/diagnosis/consume.ts → consume_diagnosis_attempt RPC)다. 이 파일은 그 두
 * 엔드포인트를 부르고, 실패를 어떻게 흡수할지(fail-open 범위)만 결정한다.
 *
 * ⚠️ 두 함수 모두 **네트워크/서버 오류는 관대하게(fail-open)** 다룬다 — 로컬
 * vite 단독 서버는 /api가 404라 개발 흐름이 막히면 안 되고, 운영에서도 일시
 * 장애로 무료 체험 학생을 막는 쪽보다는 다음 서버 게이트(진입 시 access 재조회)가
 * 뒤늦게 잡는 쪽이 낫다는 정책이다. 반대로 서버가 **명시적으로** 거부한
 * 경우(이용권 없음/만료/회차 소진/attempt 충돌)는 절대 fail-open하지 않는다 —
 * 그건 판정이 됐다는 뜻이라 관대할 이유가 없다.
 *
 * 스쿨멘토(site.features.tenantServiceGate)는 기관 한도를 서버가 집행하므로 판정 불가를
 * 열어 주지 않는다. 진입은 checkFailed, 제출은 check-failed 로 막고 다시 시도하게 한다.
 */

import { diagnosisAccessResponse } from "@winning/shared/diagnosis/access.js";
import {
  DIAGNOSIS_CONSUME_CODE,
  type diagnosisConsumeBody,
  diagnosisConsumeResponse,
} from "@winning/shared/diagnosis/consume.js";
import { IDEMPOTENCY_KEY_HEADER } from "@winning/shared/http/idempotency.js";
import type { z } from "zod";
import { site } from "@/config/site";
import { ApiError, api } from "@/lib/http/client";
import { parseTenantReason, type TenantBlockReason } from "@/lib/tenantBlock";

export interface DiagnosisAccessResult {
  allowed: boolean;
  freeAvailable: boolean | null;
  quotaRemaining: number | null;
  quotaTotal: number | null;
  planEndsAt: string | null;
  /** 스쿨멘토 기관 거부 사유. 위닝 응답에는 없어 null 이다. */
  tenantReason: TenantBlockReason | null;
  /** 스쿨멘토에서 판정을 못 받았다. 거부가 아니라 다시 시도해야 하는 상태다. */
  checkFailed: boolean;
}

export type DiagnosisConsumeResult =
  | { outcome: "proceed"; status: string }
  | {
      outcome: "blocked";
      code: string;
      message: string;
      tenantReason: TenantBlockReason | null;
    }
  | { outcome: "fail-open" }
  | { outcome: "check-failed" };

// 판정 불가(세션 없음/네트워크 실패/5xx) 시 반환값. 위닝은 allowed:true로 진입을 열어 주고
// 스쿨멘토는 allowed:false 와 checkFailed 로 막는다.
function accessUnverified(): DiagnosisAccessResult {
  const closed = site.features.tenantServiceGate;
  return {
    allowed: !closed,
    freeAvailable: null,
    quotaRemaining: null,
    quotaTotal: null,
    planEndsAt: null,
    tenantReason: null,
    checkFailed: closed,
  };
}

/** 진입 게이트. SurveyStepShell 마운트 시 1회 호출한다. */
export async function checkDiagnosisAccess(): Promise<DiagnosisAccessResult> {
  try {
    // 세션이 없으면 api 클라이언트가 헤더를 생략하고 서버가 401 로 답한다. 401 도 판정 불가라 아래에서 같이 흡수한다.
    const result = await api
      .post("diagnosis/access")
      .json(diagnosisAccessResponse);

    return {
      allowed: result.allowed,
      freeAvailable: result.freeAvailable,
      quotaRemaining: result.quotaRemaining,
      quotaTotal: result.quotaTotal,
      planEndsAt: result.planEndsAt,
      tenantReason: parseTenantReason(result.tenantReason),
      checkFailed: false,
    };
  } catch (error) {
    console.warn(
      "[diagnosisAccess] /api/diagnosis/access 실패, fail-open으로 진입 허용:",
      error,
    );
    return accessUnverified();
  }
}

// apps/api/_routes/diagnosis/consume.ts가 실제로 판정을 거부했을 때만 쓰는 코드 — 이 넷은
// consume_diagnosis_attempt RPC의 status 어휘 중 "무엇도 기록/차감하지 않고
// 막는" 경로에 대응한다(free_used/charged/already_recorded는 전부 진행 허용).
const BLOCKING_ERROR_CODES = new Set<string>([
  DIAGNOSIS_CONSUME_CODE.NO_ENTITLEMENT,
  DIAGNOSIS_CONSUME_CODE.ENTITLEMENT_EXPIRED,
  DIAGNOSIS_CONSUME_CODE.QUOTA_EXHAUSTED,
  DIAGNOSIS_CONSUME_CODE.ATTEMPT_CONFLICT,
]);

/** 소진 판정을 못 받았을 때. 위닝은 흘려보내고 스쿨멘토는 막는다. */
function consumeUnverified(): DiagnosisConsumeResult {
  return site.features.tenantServiceGate
    ? { outcome: "check-failed" }
    : { outcome: "fail-open" };
}

/**
 * 제출 소진. SurveyStepShell.submitDiagnosis가 리포트 정규화·저장 **직전**에
 * 호출한다. attemptId는 호출부가 제출 플로우당 1회 생성해 재사용해야 한다
 * (더블클릭·재시도 멱등은 서버 RPC가 이 id로 잡는다 — 여기서는 그대로 전달만 한다).
 */
export async function consumeDiagnosisAttempt(
  attemptId: string,
): Promise<DiagnosisConsumeResult> {
  const json: z.input<typeof diagnosisConsumeBody> = { attemptId };
  try {
    // 제출 플로우마다 하나인 attemptId 가 그대로 Idempotency-Key 다(재시도에 같은 값).
    const result = await api
      .post("diagnosis/consume", {
        json,
        headers: { [IDEMPOTENCY_KEY_HEADER]: attemptId },
      })
      .json(diagnosisConsumeResponse);
    return { outcome: "proceed", status: result.status };
  } catch (error) {
    if (error instanceof ApiError && BLOCKING_ERROR_CODES.has(error.code)) {
      return {
        outcome: "blocked",
        code: error.code,
        message: error.detail,
        tenantReason: parseTenantReason(error.problem?.tenantReason),
      };
    }

    // 그 외(500 INTERNAL_ERROR, 400 INVALID_ATTEMPT_ID 등 예상 밖 실패)는 서버 결함이지
    // "판정 결과"가 아니다 — 네트워크 실패와 동일하게 관대히 흡수한다.
    console.warn(
      "[diagnosisAccess] /api/diagnosis/consume 실패 — fail-open으로 제출 진행:",
      error,
    );
    return consumeUnverified();
  }
}
