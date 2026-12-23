// POST /api/diagnosis/submit  { attemptId, answers }
// Authorization: Bearer <access_token>
//
// Server-side scoring (judge-report 3-2): the server validates the v3 answers,
// fetches admission inputs, runs the engine and stores the report. Replaces the
// browser scoring plus apps/api/_routes/diagnosis/report.ts save flow.
//
//   200 { schemaVersion, payload }
//   400 INVALID_BODY | INVALID_ANSWERS
//   403 FORBIDDEN | ATTEMPT_NOT_COUNTED
//   404 ATTEMPT_NOT_FOUND
//   413 PAYLOAD_TOO_LARGE
//   (오류는 problem 바디, 계약은 packages/shared/diagnosis/submit.ts. 200 에는 ok 필드가 없다.)

import { startEarly } from "@winning/core/concurrency/startEarly.js";
import {
  type DiagnosisV3Context,
  SCHEMA_VERSION,
  scoreDiagnosisV3,
  validateAnswers,
} from "@winning/core/diagnosis-v3/index.js";
import { SITES } from "@winning/core/sites/sites.js";
import { ymdIn } from "@winning/core/time/day.js";
import { isValidTimeZone } from "@winning/core/time/zone.js";
import {
  DIAGNOSIS_MAX_ANSWERS_BYTES,
  DIAGNOSIS_SUBMIT_CODE,
  diagnosisSubmitBody,
  type diagnosisSubmitResponse,
} from "@winning/shared/diagnosis/submit.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import type { z } from "zod";
import { fetchAdmissionInputs } from "#api/_lib/diagnosis/admissionInputs.js";
import { userFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { user } from "#api/_lib/hono/user.js";
import { validate } from "#api/_lib/hono/validate.js";
import { isSchoolmentorSite } from "#api/_lib/site.js";
import { readChargedBasis } from "#api/_lib/usageBasis.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FAILED_MESSAGE = "학습진단 채점에 실패했습니다.";

const guard = user({
  unhandledMessage: FAILED_MESSAGE,
  logLabel: "diagnosis/submit",
  headers: { "Cache-Control": "no-store" },
});

export const diagnosisSubmit = userFactory
  .createApp()
  .post("/", guard, validate("json", diagnosisSubmitBody), async (c) => {
    const { supabaseAdmin, user: me } = c.var;
    const userId = me.id;

    const body = c.req.valid("json");
    const attemptId = (body.attemptId ?? "").trim();
    const answers = body.answers;
    if (!UUID_RE.test(attemptId)) {
      throw new ProblemError(
        400,
        "attemptId가 올바르지 않습니다.",
        DIAGNOSIS_SUBMIT_CODE.INVALID_BODY,
      );
    }
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
      throw new ProblemError(
        400,
        "answers가 올바르지 않습니다.",
        DIAGNOSIS_SUBMIT_CODE.INVALID_BODY,
      );
    }
    if (
      Buffer.byteLength(JSON.stringify(answers), "utf8") >
      DIAGNOSIS_MAX_ANSWERS_BYTES
    ) {
      throw new ProblemError(
        413,
        "답안 데이터가 너무 큽니다.",
        DIAGNOSIS_SUBMIT_CODE.PAYLOAD_TOO_LARGE,
      );
    }

    // Ownership and tenant rule moved as-is from report.ts.
    const { data: attemptRow, error: attemptError } = await supabaseAdmin
      .from("diagnosis_attempts")
      .select("profile_id, kind")
      .eq("id", attemptId)
      .maybeSingle();
    if (attemptError) {
      console.error("diagnosis/submit attempt 조회 실패:", attemptError);
      throw new ProblemError(500, FAILED_MESSAGE, PROBLEM_CODE.INTERNAL_ERROR);
    }
    if (!attemptRow) {
      throw new ProblemError(
        404,
        "제출 기록을 찾을 수 없습니다.",
        DIAGNOSIS_SUBMIT_CODE.ATTEMPT_NOT_FOUND,
      );
    }
    if (attemptRow.profile_id !== userId) {
      throw new ProblemError(
        403,
        "본인 제출 건만 저장할 수 있습니다.",
        DIAGNOSIS_SUBMIT_CODE.FORBIDDEN,
      );
    }
    const basis = await readChargedBasis(supabaseAdmin, userId, {
      kind: "diagnosis_attempt",
      id: attemptId,
    });
    if (basis === "tenant" && attemptRow.kind !== "tenant") {
      throw new ProblemError(
        403,
        "이용 횟수가 센 제출만 저장할 수 있습니다.",
        DIAGNOSIS_SUBMIT_CODE.ATTEMPT_NOT_COUNTED,
      );
    }

    // Student name, join date and diagnosis zone: profiles.name, created_at and
    // time_zone. The diagnosis day is the member's local day in profiles.time_zone,
    // set by the server (judge-report 3-2); a missing or invalid zone reads as UTC.
    // The profile read starts with the replay check: neither needs the other, and the
    // replay answer (or its error) still comes first, as before.
    const profileRead = startEarly(
      supabaseAdmin
        .from("profiles")
        .select("name, created_at, time_zone")
        .eq("id", userId)
        .maybeSingle(),
    );

    // Idempotent replay: a stored report is returned as is, never recomputed.
    const { data: stored, error: storedError } = await supabaseAdmin
      .from("diagnosis_reports")
      .select("schema_version, payload")
      .eq("attempt_id", attemptId)
      .maybeSingle();
    if (storedError) {
      console.error("diagnosis/submit 기존 리포트 조회 실패:", storedError);
      throw new ProblemError(500, FAILED_MESSAGE, PROBLEM_CODE.INTERNAL_ERROR);
    }
    if (stored) {
      return c.json({
        schemaVersion: stored.schema_version,
        payload: stored.payload,
      } satisfies z.output<typeof diagnosisSubmitResponse>);
    }

    const { data: profile, error: profileError } = await profileRead;
    if (profileError) {
      console.error("diagnosis/submit profile 조회 실패:", profileError);
      throw new ProblemError(500, FAILED_MESSAGE, PROBLEM_CODE.INTERNAL_ERROR);
    }
    const memberTz = isValidTimeZone(profile?.time_zone)
      ? profile.time_zone
      : "UTC";
    const diagnosedAt = ymdIn(new Date(), memberTz);
    const validated = validateAnswers(answers, diagnosedAt);
    if (!validated.ok) {
      throw new ProblemError(
        400,
        "답안이 올바르지 않습니다.",
        DIAGNOSIS_SUBMIT_CODE.INVALID_ANSWERS,
        {
          errors: validated.errors.map((error) => ({
            path: error.question,
            message: error.reason,
          })),
        },
      );
    }

    // (07 B24: a missing join date falls back to the diagnosis date in the engine).
    const name = typeof profile?.name === "string" ? profile.name.trim() : "";
    const context: DiagnosisV3Context = {
      diagnosedAt,
      joinedAt: profile?.created_at
        ? ymdIn(profile.created_at, memberTz)
        : null,
      admission: validated.answers.q15
        ? await fetchAdmissionInputs(supabaseAdmin, validated.answers.q15)
        : null,
      studentName: name.length > 0 ? name : null,
      // a site with callmentor closed never ranks CALL (customer answer: fill with the next rank)
      excludedServices: SITES[isSchoolmentorSite() ? "schoolmentor" : "winning"]
        .features.callmentor
        ? []
        : ["CALL"],
    };

    const payload = scoreDiagnosisV3(validated.answers, context);

    // Insert on conflict do nothing, then read back: two concurrent submits for
    // one attempt both answer with the single stored row.
    const { error: upsertError } = await supabaseAdmin
      .from("diagnosis_reports")
      .upsert(
        {
          attempt_id: attemptId,
          profile_id: userId,
          schema_version: SCHEMA_VERSION,
          diagnosed_at: diagnosedAt,
          snapshot: { answers: validated.answers, context },
          payload,
        },
        { onConflict: "attempt_id", ignoreDuplicates: true },
      );
    if (upsertError) {
      console.error("diagnosis/submit insert 실패:", upsertError);
      throw new ProblemError(500, FAILED_MESSAGE, PROBLEM_CODE.INTERNAL_ERROR);
    }
    const { data: saved, error: savedError } = await supabaseAdmin
      .from("diagnosis_reports")
      .select("schema_version, payload")
      .eq("attempt_id", attemptId)
      .maybeSingle();
    if (savedError || !saved) {
      console.error("diagnosis/submit 저장 리포트 조회 실패:", savedError);
      throw new ProblemError(500, FAILED_MESSAGE, PROBLEM_CODE.INTERNAL_ERROR);
    }
    return c.json({
      schemaVersion: saved.schema_version,
      payload: saved.payload,
    } satisfies z.output<typeof diagnosisSubmitResponse>);
  })
  .all("/", methodNotAllowed("POST"));
