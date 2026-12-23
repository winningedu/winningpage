import { describe, expect, test } from "vitest";
import { callItemSchema } from "#shared/ai-telemetry/contract.js";

describe("callItemSchema 상태", () => {
  test("ai_model_calls_status_check 와 같은 ok, error 만 받는다", () => {
    expect(callItemSchema.shape.status.safeParse("ok").success).toBe(true);
    expect(callItemSchema.shape.status.safeParse("error").success).toBe(true);
    expect(callItemSchema.shape.status.safeParse("done").success).toBe(false);
  });
});
