import { describe, expect, test } from "vitest";
import { TRACK_CODES } from "#core/diagnosis-v3/codes.js";
import { diagnosisV3DocumentSchema } from "#core/diagnosis-v3/document.js";
import { scoreDiagnosisV3 } from "#core/diagnosis-v3/index.js";
import {
  CALC_EXAMPLE_CONTEXT,
  validAnswers,
} from "#core/diagnosis-v3/testFixtures.js";

const stored = (track: (typeof TRACK_CODES)[number]) =>
  JSON.parse(
    JSON.stringify(scoreDiagnosisV3(validAnswers(track), CALC_EXAMPLE_CONTEXT)),
  );

describe("diagnosisV3DocumentSchema", () => {
  test.each(TRACK_CODES)(
    "%s engine output read back from jsonb passes",
    (track) => {
      const result = diagnosisV3DocumentSchema.safeParse(stored(track));
      expect(result.error?.issues).toBeUndefined();
      expect(result.success).toBe(true);
    },
  );

  test("a missing page field fails with its path", () => {
    const payload = stored("H12");
    delete payload.pages.p1.title;
    const result = diagnosisV3DocumentSchema.safeParse(payload);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "pages.p1.title",
    ]);
  });

  test("a wrong version tag fails", () => {
    const result = diagnosisV3DocumentSchema.safeParse({
      ...stored("H12"),
      version: "2026-01-v2",
    });
    expect(result.success).toBe(false);
  });
});
