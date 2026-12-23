// Entry of the v3 diagnosis engine. Pure TS shared by apps/api/ and apps/web/src/: no
// React, clock, site config or Supabase; inputs arrive as arguments.

import { buildPages, scoreEngine } from "#core/diagnosis-v3/report.js";
import type {
  DiagnosisV3Answers,
  DiagnosisV3Context,
  DiagnosisV3Document,
} from "#core/diagnosis-v3/types.js";
import { SCHEMA_VERSION } from "#core/diagnosis-v3/version.js";

export * from "#core/diagnosis-v3/types.js";
export {
  type ValidationError,
  validateAnswers,
} from "#core/diagnosis-v3/validate.js";
export { SCHEMA_VERSION } from "#core/diagnosis-v3/version.js";

export function scoreDiagnosisV3(
  answers: DiagnosisV3Answers,
  context: DiagnosisV3Context,
): DiagnosisV3Document {
  const engine = scoreEngine(answers, context);
  return {
    version: SCHEMA_VERSION,
    scores: engine.scores,
    pages: buildPages(engine),
  };
}
