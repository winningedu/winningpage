// POST /api/diagnosis/consume  { attemptId }
// Authorization: Bearer <access_token>
//
// 학습진단 제출 소진 — consume_diagnosis_attempt RPC(supabase/migrations/
// 20260821000005_diagnosis_gating.sql)를 감싸는 유일한 라우트다. 무료 1회
// 미사용이면 무료로 기록하고, 사용했으면 diagnose 이용권 회차에서 1개 차감한다.
// attemptId는 클라이언트가 제출 직전에 만드는 uuid로, 더블클릭·재시도 멱등 키다
// (RPC pk 충돌이 아니라 같은 attempt id 재조회로 처리된다 — 아래 already_recorded).
// 브라우저는 같은 uuid 를 Idempotency-Key 헤더로도 보낸다(소유자 결정 S3). 헤더가 없으면 400 IDEMPOTENCY_KEY_REQUIRED,
// 끝난 키는 첫 2xx 응답을 그대로 돌려준다(apps/api/_lib/hono/idempotency.ts). RPC 의 attempt id 판정은 24시간이 지난 재시도를 막는 둘째 줄로 남는다.
//
// 응답 규격(계약은 packages/shared/diagnosis/consume.ts, 오류는 problem 바디이고 200 에는 ok 필드가 없다)
//
//   응답 200 { status:'free_used'|'charged'|'already_recorded', charged,
//           quotaRemaining, quotaTotal, planEndsAt }
//   → 400 INVALID_ATTEMPT_ID
//   → 401 UNAUTHENTICATED
//   → 403 NO_ENTITLEMENT / ENTITLEMENT_EXPIRED
//   → 405 METHOD_NOT_ALLOWED
//   → 409 QUOTA_EXHAUSTED / ATTEMPT_CONFLICT
//   응답 500 INTERNAL_ERROR
//   스쿨멘토(SITE=schoolmentor)는 fn_consume_tenant_diagnosis 로 기관 한도에서 센다. 코드는 같고
//   403, 409 응답에 tenantReason(catch_all|disabled|outside_period|grace|month_cap|term_cap)이 더 실린다.
//   catch_all, disabled 는 403 NO_ENTITLEMENT, outside_period, grace 는 403 ENTITLEMENT_EXPIRED,
//   month_cap, term_cap 은 409 QUOTA_EXHAUSTED 다. 성공 status 는 charged 또는 already_recorded 다.
//
// ⚠️ RPC는 service_role 전용(SECURITY DEFINER, grant는 service_role에만)이라
//    이 라우트가 유일한 소비 진입점이다 — 프런트가 diagnosis_attempts에 직접 쓸 방법이 없다.
//

import {
  DIAGNOSIS_CONSUME_CODE,
  diagnosisConsumeBody,
  type diagnosisConsumeResponse,
} from "@winning/shared/diagnosis/consume.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { userFactory } from "#api/_lib/hono/factory.js";
import { idempotency } from "#api/_lib/hono/idempotency.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import {
  mapTenantConsumeResult,
  readTenantQuota,
  readTenantUsage,
} from "#api/_lib/tenantUsage.js";
import { readChargeBasis } from "#api/_lib/usageBasis.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FAILED_MESSAGE = "학습진단 제출 처리에 실패했습니다.";
const NO_ENTITLEMENT_MESSAGE = "유료 이용권을 결제하신 뒤 이용할 수 있습니다.";
const EXPIRED_MESSAGE = "이용권 사용 기간이 끝났어요.";
const EXHAUSTED_MESSAGE = "이용 가능한 횟수를 모두 사용했어요.";
const CONFLICT_MESSAGE = "이미 사용된 요청입니다. 다시 시도해 주세요.";

const guard = user({
  unhandledMessage: FAILED_MESSAGE,
  logLabel: "diagnosis/consume",
  headers: { "Cache-Control": "no-store" },
});

export const diagnosisConsume = userFactory
  .createApp()
  .post(
    "/",
    guard,
    idempotency(),
    validate("json", diagnosisConsumeBody),
    async (c) => {
      const { supabaseAdmin, user: me } = c.var;
      const userId = me.id;

      const attemptId = (c.req.valid("json").attemptId ?? "").trim();
      if (!UUID_RE.test(attemptId)) {
        throw new ProblemError(
          400,
          "attemptId가 올바르지 않습니다.",
          DIAGNOSIS_CONSUME_CODE.INVALID_ATTEMPT_ID,
        );
      }

      // 기관 이용권이면 기관 한도에서 센다(무료 1회 없음). 결과를 아래 같은 응답 코드로 옮기고
      // 거부 사유는 tenantReason(catch_all, disabled, outside_period, grace, month_cap, term_cap)에 둔다.
      if ((await readChargeBasis(supabaseAdmin, userId)) === "tenant") {
        const { data: tenantResult, error: tenantError } =
          await supabaseAdmin.rpc("fn_consume_tenant_diagnosis", {
            p_attempt_id: attemptId,
            p_profile: userId,
          });
        if (tenantError) {
          console.error("diagnosis/consume 기관 RPC 실패:", tenantError);
          throw new ProblemError(
            500,
            FAILED_MESSAGE,
            PROBLEM_CODE.INTERNAL_ERROR,
          );
        }
        if (tenantResult === "attempt_conflict") {
          throw new ProblemError(
            409,
            CONFLICT_MESSAGE,
            DIAGNOSIS_CONSUME_CODE.ATTEMPT_CONFLICT,
          );
        }
        const mapped = mapTenantConsumeResult(
          tenantResult === "already_recorded"
            ? "already_consumed"
            : tenantResult,
        );
        const quota = readTenantQuota(
          await readTenantUsage(supabaseAdmin, userId, "diagnose"),
        );
        const quotaFields = {
          quotaRemaining: quota.quotaRemaining,
          quotaTotal: quota.quotaTotal,
          planEndsAt: quota.planEndsAt,
        };
        const tenantReason = mapped.tenantReason;
        if (mapped.status === "charged") {
          return c.json({
            status: "charged",
            charged: true,
            ...quotaFields,
          } satisfies z.output<typeof diagnosisConsumeResponse>);
        }
        if (mapped.status === "already_charged") {
          return c.json({
            status: "already_recorded",
            charged: false,
            ...quotaFields,
          } satisfies z.output<typeof diagnosisConsumeResponse>);
        }
        if (mapped.status === "quota_exhausted") {
          throw new ProblemError(
            409,
            EXHAUSTED_MESSAGE,
            DIAGNOSIS_CONSUME_CODE.QUOTA_EXHAUSTED,
            { ...quotaFields, tenantReason },
          );
        }
        if (mapped.status === "entitlement_expired") {
          throw new ProblemError(
            403,
            EXPIRED_MESSAGE,
            DIAGNOSIS_CONSUME_CODE.ENTITLEMENT_EXPIRED,
            { planEndsAt: quotaFields.planEndsAt, tenantReason },
          );
        }
        throw new ProblemError(
          403,
          NO_ENTITLEMENT_MESSAGE,
          DIAGNOSIS_CONSUME_CODE.NO_ENTITLEMENT,
          { tenantReason },
        );
      }

      const { data: resultRaw, error: rpcError } = await supabaseAdmin.rpc(
        "consume_diagnosis_attempt",
        {
          p_attempt_id: attemptId,
          p_profile_id: userId,
          p_reason: "diagnosis:survey-submit",
        },
      );

      if (rpcError) {
        console.error("diagnosis/consume RPC 실패:", rpcError);
        throw new ProblemError(
          500,
          FAILED_MESSAGE,
          PROBLEM_CODE.INTERNAL_ERROR,
        );
      }

      const result =
        resultRaw && typeof resultRaw === "object" ? resultRaw : {};
      const status = String(result.status || "");

      const quotaFields = {
        quotaRemaining: result.quota_remaining ?? null,
        quotaTotal: result.quota_total ?? null,
        planEndsAt: result.plan_ends_at ?? null,
      };

      if (status === "free_used" || status === "charged") {
        return c.json({
          status,
          charged: result.charged === true,
          ...quotaFields,
        } satisfies z.output<typeof diagnosisConsumeResponse>);
      }

      if (status === "already_recorded") {
        // 멱등 재생. 같은 attemptId로 재호출(더블클릭, 네트워크 재시도). 이번 호출로는
        // 아무것도 다시 차감하지 않는다.
        return c.json({
          status,
          charged: false,
          ...quotaFields,
        } satisfies z.output<typeof diagnosisConsumeResponse>);
      }

      if (status === "no_entitlement") {
        throw new ProblemError(
          403,
          NO_ENTITLEMENT_MESSAGE,
          DIAGNOSIS_CONSUME_CODE.NO_ENTITLEMENT,
        );
      }

      if (status === "entitlement_expired") {
        throw new ProblemError(
          403,
          EXPIRED_MESSAGE,
          DIAGNOSIS_CONSUME_CODE.ENTITLEMENT_EXPIRED,
          { planEndsAt: quotaFields.planEndsAt },
        );
      }

      if (status === "quota_exhausted") {
        throw new ProblemError(
          409,
          EXHAUSTED_MESSAGE,
          DIAGNOSIS_CONSUME_CODE.QUOTA_EXHAUSTED,
          quotaFields,
        );
      }

      if (status === "attempt_conflict") {
        // 남의 attemptId 재사용. 정상 흐름에서는 나오지 않는다(클라이언트가 매 제출
        // 플로우마다 crypto.randomUUID()로 새로 만든다).
        throw new ProblemError(
          409,
          CONFLICT_MESSAGE,
          DIAGNOSIS_CONSUME_CODE.ATTEMPT_CONFLICT,
        );
      }

      console.error("diagnosis/consume 알 수 없는 RPC 상태:", status);
      throw new ProblemError(500, FAILED_MESSAGE, PROBLEM_CODE.INTERNAL_ERROR);
    },
  )
  .all("/", methodNotAllowed("POST"));
