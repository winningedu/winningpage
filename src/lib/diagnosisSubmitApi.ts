// v3 learning diagnosis submit client: the server validates the answers,
// scores them and stores the report (judge-report 3-2). The browser no longer
// scores or saves a report itself.

import { QUESTION_IDS } from "@winning/core/diagnosis-v3/codes.js";
import { diagnosisV3DocumentSchema } from "@winning/core/diagnosis-v3/document.js";
import type {
  AdmissionTarget,
  DiagnosisV3Document,
  ValidationError,
} from "@winning/core/diagnosis-v3/index.js";
import {
  DIAGNOSIS_SUBMIT_CODE,
  diagnosisAnswerReason,
  type diagnosisSubmitBody,
  diagnosisSubmitResponse,
} from "@winning/shared/diagnosis/submit.js";
import { z } from "zod";
import { NO_SUBJECT_REFLECTION_LABEL } from "@/lib/diagnosisAdmissionCascade";
import {
  fetchAdmissionDepartments,
  fetchAdmissionUniversities,
} from "@/lib/diagnosisAdmissionMasterQueries";
import { ApiError, api } from "@/lib/http/client";

export type DiagnosisSubmitResult =
  | {
      ok: true;
      schemaVersion: string;
      payload: DiagnosisV3Document;
    }
  | { ok: false; reason: "no-session" | "network" }
  | {
      ok: false;
      reason: "rejected";
      status: number;
      code: string | null;
      message: string | null;
      /** INVALID_ANSWERS only: the server validateAnswers errors */
      errors?: readonly ValidationError[];
    };

/** q15 cascade state: display names picked on each step. */
export type AdmissionCascadeValue = Readonly<
  Partial<
    Record<
      | "university"
      | "department"
      | "admissionType"
      | "detailType"
      | "subjectReflection",
      string
    >
  >
>;

export type AdmissionTargetResult =
  | { ok: true; target: AdmissionTarget }
  | { ok: false };

// The wire payload is open (stored jsonb); the document schema checks it here.
const submitResponse = diagnosisSubmitResponse.extend({
  payload: diagnosisV3DocumentSchema,
});

// INVALID_ANSWERS problem errors: path is the question id, message the reason token.
const answerErrors = z.array(
  z.object({
    path: z.enum([...QUESTION_IDS, "q3Target", "unknown"]),
    message: diagnosisAnswerReason,
  }),
);

/** POST /api/diagnosis/submit { attemptId, answers }. Never throws. */
export async function submitDiagnosisV3(input: {
  attemptId: string;
  answers: Record<string, unknown>;
}): Promise<DiagnosisSubmitResult> {
  const json: z.input<typeof diagnosisSubmitBody> = {
    attemptId: input.attemptId,
    answers: input.answers,
  };
  try {
    const body = await api
      .post("diagnosis/submit", { json })
      .json(submitResponse);
    return {
      ok: true,
      schemaVersion: body.schemaVersion,
      payload: body.payload,
    };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status === null) {
      return { ok: false, reason: "network" };
    }
    // 401 = the access token expired or was revoked (or there was no session)
    if (error.status === 401) return { ok: false, reason: "no-session" };
    const parsed =
      error.code === DIAGNOSIS_SUBMIT_CODE.INVALID_ANSWERS
        ? answerErrors.safeParse(error.problem?.errors)
        : null;
    return {
      ok: false,
      reason: "rejected",
      status: error.status,
      code: error.problem ? error.code : null,
      message: error.problem ? error.detail : null,
      ...(parsed?.success
        ? {
            errors: parsed.data.map((item) => ({
              question: item.path,
              reason: item.message,
            })),
          }
        : {}),
    };
  }
}

/**
 * The q15 cascade holds display names; the server looks admission_results up
 * by university_key and department_key, so the names are mapped back here.
 * A failed lookup or a name missing from the list is a failure, never an
 * absent q15: the stored report would otherwise lose q15..q18 for good.
 */
export async function resolveAdmissionTarget(
  cascade: AdmissionCascadeValue,
): Promise<AdmissionTargetResult> {
  const { university, department, admissionType, detailType } = cascade;
  if (!university || !department || !admissionType || !detailType) {
    return { ok: false };
  }
  const universities = await fetchAdmissionUniversities();
  if (universities.error) return { ok: false };
  const universityKey = universities.data.find(
    (row) => row.university_name === university,
  )?.university_key;
  if (!universityKey) return { ok: false };
  const departments = await fetchAdmissionDepartments(universityKey);
  if (departments.error) return { ok: false };
  const departmentKey = departments.data.find(
    (row) => row.department_name === department,
  )?.department_key;
  if (!departmentKey) return { ok: false };
  const reflection = cascade.subjectReflection;
  return {
    ok: true,
    target: {
      universityKey,
      departmentKey,
      mainTrack: admissionType,
      admissionTrack: detailType,
      subjectReflection:
        !reflection || reflection === NO_SUBJECT_REFLECTION_LABEL
          ? null
          : reflection,
    },
  };
}
