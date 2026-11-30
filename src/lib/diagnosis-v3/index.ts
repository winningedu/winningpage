// Entry of the v3 diagnosis engine. Pure TS shared by api/ and src/: no
// React, clock, site config or Supabase; inputs arrive as arguments.

import { buildPages, scoreEngine } from "./report.js";
import type {
  DiagnosisV3Answers,
  DiagnosisV3Context,
  DiagnosisV3Document,
} from "./types.js";
import { SCHEMA_VERSION } from "./version.js";

export * from "./types.js";
export {
  type ValidationError,
  validateAnswers,
} from "./validate.js";
export { SCHEMA_VERSION } from "./version.js";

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
