import { describe, expect, test } from "vitest";
import { submissionSchemaSchema } from "#shared/performance/submission.js";

const field = {
  key: "intro",
  label: "서론",
  helper: "주제를 고른 까닭을 씁니다.",
  example: "예시 문장",
  required: true,
};
const schema = {
  type: "report",
  label: "보고서형",
  notice: "안내",
  fields: [field],
};

describe("submissionSchemaSchema", () => {
  test("서버가 보내는 항목(key, label, helper, example, required)을 받는다", () => {
    expect(submissionSchemaSchema.safeParse(schema).success).toBe(true);
  });

  test("helper 나 example 이 문자열이 아니면 받지 않는다", () => {
    for (const bad of [
      { ...field, helper: 1 },
      { ...field, example: null },
      { key: "intro", label: "서론", helper: "h", required: true },
      { key: "intro", label: "서론", example: "e", required: true },
    ]) {
      expect(
        submissionSchemaSchema.safeParse({ ...schema, fields: [bad] }).success,
      ).toBe(false);
    }
  });
});
