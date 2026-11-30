import { describe, expect, it } from "vitest";
import { createAiTrace } from "../../ai/telemetry/trace.js";
import { MAX_MODEL_ATTEMPTS_PER_STEP } from "../validation.js";
import type { PromptBundle } from "./prompts.js";
import {
  callModelWith,
  chargeGate,
  claimErrorOf,
  failureErrorOf,
  interpretTerminate,
  isCharged,
  needsReverse,
  REPEATED_FAILURE_ERROR,
  REPORT_MODEL_TEMPERATURE,
  shouldTerminate,
  stepResponse,
  toStoredOutputs,
  validateReportBody,
} from "./reportBody.js";
import { emptyStepRecord } from "./stepState.js";
import type { StepState } from "./types.js";

const ID = "6f1c2a4e-1b2d-4c3e-8f9a-0123456789ab";

describe("validateReportBody", () => {
  it("올바른 reportId 와 step 을 받는다", () => {
    expect(validateReportBody({ reportId: ID, step: 3 })).toEqual({
      ok: true,
      body: { reportId: ID, step: 3 },
    });
  });

  it.each([
    [null],
    ["x"],
    [{ step: 1 }],
    [{ reportId: "abc", step: 1 }],
    [{ reportId: ID, step: 0 }],
    [{ reportId: ID, step: 9 }],
    [{ reportId: ID, step: 1.5 }],
    [{ reportId: ID, step: "2" }],
  ])("잘못된 바디는 거부한다 %#", (raw) => {
    const r = validateReportBody(raw);
    expect(r.ok).toBe(false);
  });
});

describe("stepResponse", () => {
  const state: StepState = {
    steps: {
      1: { ...emptyStepRecord(), status: "ok", attempts: 1 },
      2: { ...emptyStepRecord(), status: "failed", attempts: 2 },
    },
  };

  it("해당 단계 시도 횟수, 다음 단계, 진행 목록을 싣는다", () => {
    const r = stepResponse({ reportId: ID, step: 2, state, result: "failed" });
    expect(r).toMatchObject({
      ok: true,
      reportId: ID,
      step: 2,
      result: "failed",
      attempts: 2,
      nextStep: 2,
    });
    expect(r.progress).toHaveLength(8);
  });

  it("선택 필드는 주어졌을 때만 싣는다", () => {
    const bare = stepResponse({ reportId: ID, step: 1, state, result: "ok" });
    expect(bare).not.toHaveProperty("issues");
    expect(bare).not.toHaveProperty("charged");
    expect(bare).not.toHaveProperty("completion");
    const full = stepResponse({
      reportId: ID,
      step: 1,
      state,
      result: "ok",
      issues: [{ code: "a", message: "b" }],
      charged: false,
      completion: { issuedAt: "t", planItemCount: 4 },
    });
    expect(full.charged).toBe(false);
    expect(full.completion).toEqual({ issuedAt: "t", planItemCount: 4 });
    expect(full.issues).toHaveLength(1);
  });
});

describe("claimErrorOf", () => {
  it("선점 거절 종류를 상태와 코드로 옮긴다", () => {
    expect(claimErrorOf({ kind: "locked" })).toMatchObject({
      status: 409,
      code: "REPORT_LOCKED",
    });
    const order = claimErrorOf({ kind: "order", currentStep: 3 });
    expect(order).toMatchObject({ status: 409, code: "STEP_ORDER" });
    expect(order.message).toContain("3");
    expect(claimErrorOf({ kind: "running" })).toMatchObject({
      status: 409,
      code: "STEP_RUNNING",
    });
    expect(claimErrorOf({ kind: "exhausted", attempts: 10 })).toMatchObject({
      status: 409,
      code: "ATTEMPTS_EXHAUSTED",
    });
  });
});

describe("failureErrorOf", () => {
  it.each([
    ["validation", 422, "STEP_VALIDATION_FAILED"],
    ["upstream", 502, "MODEL_UPSTREAM_FAILED"],
    ["timeout", 504, "STEP_TIMEOUT"],
    ["fatal", 500, "STEP_FATAL"],
  ] as const)("%s", (failure, status, code) => {
    expect(failureErrorOf(failure)).toMatchObject({ status, code });
  });
});

describe("REPEATED_FAILURE_ERROR", () => {
  it("같은 검증 실패 반복 종결은 전용 코드와 내부 검증 문구 없는 안내를 쓴다", () => {
    expect(REPEATED_FAILURE_ERROR).toMatchObject({
      status: 422,
      code: "STEP_REPEATED_FAILURE",
    });
    expect(REPEATED_FAILURE_ERROR.message).toContain("이용권은 복구됐어요");
    expect(REPEATED_FAILURE_ERROR.message).not.toContain("근거 id");
  });
});

describe("shouldTerminate", () => {
  const withAttempts = (attempts: number): StepState => ({
    steps: { 2: { ...emptyStepRecord(), status: "failed", attempts } },
  });

  it("fatal 이면 즉시 종결한다", () => {
    expect(shouldTerminate(withAttempts(1), 2, "fatal")).toBe(true);
  });
  it("시도 상한에 닿으면 종결한다", () => {
    expect(
      shouldTerminate(withAttempts(MAX_MODEL_ATTEMPTS_PER_STEP), 2, "upstream"),
    ).toBe(true);
  });
  it("상한 전이면 종결하지 않는다", () => {
    expect(shouldTerminate(withAttempts(1), 2, "validation")).toBe(false);
  });
});

describe("toStoredOutputs", () => {
  it("행의 산출 컬럼과 step_state.planDraft 를 뽑는다", () => {
    const draft = [{ title: "x" }];
    const out = toStoredOutputs({
      signals: { a: 1 },
      narrative_theme: "주제",
      grade_subthemes: [1],
      stage: "탐색",
      consistency: { c: 1 },
      axis_scores: [2],
      sections: [3],
      step_state: { steps: {}, planDraft: draft },
    });
    expect(out).toEqual({
      signals: { a: 1 },
      narrative_theme: "주제",
      grade_subthemes: [1],
      stage: "탐색",
      consistency: { c: 1 },
      axis_scores: [2],
      sections: [3],
      planDraft: draft,
    });
  });

  it("step_state 가 비어 있으면 planDraft 는 undefined 다", () => {
    const out = toStoredOutputs({
      signals: null,
      narrative_theme: null,
      grade_subthemes: null,
      stage: null,
      consistency: null,
      axis_scores: null,
      sections: null,
      step_state: {},
    });
    expect(out.planDraft).toBeUndefined();
  });
});

describe("callModelWith", () => {
  it("번들과 signal 을 callStructured 옵션으로 넘기고 text 와 finishReason 을 돌려준다", async () => {
    const calls: unknown[][] = [];
    const callStructured = async (...args: unknown[]) => {
      calls.push(args);
      return { text: "{}", finishReason: "MAX_TOKENS" };
    };
    const schema = { type: "object" };
    const signal = new AbortController().signal;
    const out = await callModelWith(callStructured)(
      {
        system: "S",
        user: "U",
        responseSchema: schema as never,
        maxOutputTokens: 1234,
        callInfo: {
          step: 3,
          kind: "step",
          sectionId: null,
          batchIndex: null,
          attempt: 0,
        },
      },
      signal,
    );
    expect(out).toEqual({ text: "{}", finishReason: "MAX_TOKENS" });
    expect(calls[0]).toEqual([
      "S",
      "U",
      {
        responseMimeType: "application/json",
        responseSchema: schema,
        maxOutputTokens: 1234,
        temperature: REPORT_MODEL_TEMPERATURE,
        abortSignal: signal,
      },
    ]);
    expect(REPORT_MODEL_TEMPERATURE).toBe(0.2);
  });
});

describe("callModelWith 계기판", () => {
  const OK_CALL = {
    kind: "generate" as const,
    model: "gemini-2.5-flash",
    startedAt: 1_700_000_000_000,
    latencyMs: 10,
    transportAttempt: 1,
    status: "ok" as const,
  };
  type Options = {
    telemetry?: ReturnType<typeof createAiTrace>;
    temperature?: number;
    responseSchema?: unknown;
    maxOutputTokens?: number;
  };
  const bundleOf = (
    info: Partial<PromptBundle["callInfo"]> & {
      kind: PromptBundle["callInfo"]["kind"];
    },
    schema: unknown = { type: "object" },
  ): PromptBundle => ({
    system: "S",
    user: "U",
    responseSchema: schema as never,
    maxOutputTokens: 4321,
    callInfo: {
      step: 4,
      sectionId: null,
      batchIndex: null,
      attempt: 0,
      ...info,
    },
  });

  it("callInfo 마다 다른 callKey 의 자식 핸들을 만들어 넘긴다", async () => {
    const telemetry = createAiTrace({
      service: "growth",
      feature: "report_step",
      step: "9",
    });
    const seen: Options[] = [];
    const callStructured = async (_s: string, _u: string, o: Options) => {
      seen.push(o);
      o.telemetry?.recordCall(OK_CALL);
      return { text: "{}", finishReason: "STOP" };
    };
    const call = callModelWith(callStructured as never, telemetry);
    const signal = new AbortController().signal;
    await call(bundleOf({ step: 1, kind: "batch", batchIndex: 2 }), signal);
    await call(bundleOf({ kind: "section", sectionId: "2-1" }), signal);
    await call(bundleOf({ kind: "match" }), signal);
    await call(bundleOf({ step: 7, kind: "planDraft" }), signal);
    await call(bundleOf({ step: 3, kind: "step" }), signal);
    expect(telemetry.calls.map((r) => [r.step, r.call_key, r.attempt])).toEqual(
      [
        ["1", "batch:2", 1],
        ["4", "section:2-1", 1],
        ["4", "match", 1],
        ["7", "planDraft", 1],
        ["3", "step", 1],
      ],
    );
    for (const o of seen) {
      expect(o.telemetry).not.toBe(telemetry);
      expect(o.temperature).toBe(0.2);
      expect(o.maxOutputTokens).toBe(4321);
    }
  });

  it("옵션의 스키마와 출력 한도는 bundle 값 그대로다", async () => {
    const telemetry = createAiTrace({ service: "growth", feature: "f" });
    const seen: Options[] = [];
    const callStructured = async (_s: string, _u: string, o: Options) => {
      seen.push(o);
      return { text: "{}", finishReason: "STOP" };
    };
    const schema = { type: "object", properties: { a: { type: "string" } } };
    await callModelWith(callStructured as never, telemetry)(
      bundleOf({ kind: "section", sectionId: "1-1" }, schema),
      new AbortController().signal,
    );
    expect(seen[0]?.responseSchema).toBe(schema);
  });

  it("재요청(attempt 1)은 attempt 2 와 넘겨받은 재요청 사유를, 첫 호출은 사유 null 을 기록한다", async () => {
    const telemetry = createAiTrace({ service: "growth", feature: "f" });
    const callStructured = async (_s: string, _u: string, o: Options) => {
      o.telemetry?.recordCall(OK_CALL);
      return { text: "{}", finishReason: "STOP" };
    };
    const call = callModelWith(callStructured as never, telemetry);
    const signal = new AbortController().signal;
    await call(bundleOf({ kind: "match" }), signal, { retryReason: "x" });
    await call(bundleOf({ kind: "match", attempt: 1 }), signal, {
      retryReason: "truncated,missing_section",
    });
    expect(telemetry.calls.map((r) => [r.attempt, r.retry_reason])).toEqual([
      [1, null],
      [2, "truncated,missing_section"],
    ]);
  });

  it("돌려준 annotate 는 그 호출의 행에만 검증 결과를 붙인다", async () => {
    const telemetry = createAiTrace({ service: "growth", feature: "f" });
    const callStructured = async (_s: string, _u: string, o: Options) => {
      o.telemetry?.recordCall(OK_CALL);
      return { text: "{}", finishReason: "STOP" };
    };
    const call = callModelWith(callStructured as never, telemetry);
    const signal = new AbortController().signal;
    const first = await call(
      bundleOf({ kind: "section", sectionId: "2-1" }),
      signal,
    );
    const second = await call(
      bundleOf({ kind: "section", sectionId: "2-2" }),
      signal,
    );
    second.annotate?.({ validation: "ok" });
    first.annotate?.({ validation: "failed", issueCodes: ["bad"] });
    expect(
      telemetry.calls.map((r) => [r.call_key, r.validation, r.issue_codes]),
    ).toEqual([
      ["section:2-1", "failed", ["bad"]],
      ["section:2-2", "ok", null],
    ]);
  });
});

type ChargeRow = Parameters<typeof isCharged>[0];
const row = (over: Partial<ChargeRow> = {}): ChargeRow => ({
  ledger_id: null,
  ledger_reversed_at: null,
  status: "draft",
  ...over,
});

describe("isCharged, needsReverse", () => {
  it("ledger_id 가 없으면 미차감", () => {
    expect(isCharged(row())).toBe(false);
    expect(needsReverse(row())).toBe(false);
  });

  it("ledger_id 가 있고 되돌리지 않았으면 차감 상태", () => {
    const r = row({ ledger_id: "L1" });
    expect(isCharged(r)).toBe(true);
    expect(needsReverse(r)).toBe(true);
  });

  it("되돌린 회차는 미차감", () => {
    const r = row({ ledger_id: "L1", ledger_reversed_at: "2026-01-01" });
    expect(isCharged(r)).toBe(false);
    expect(needsReverse(r)).toBe(false);
  });
});

describe("chargeGate", () => {
  it("1단계 미차감은 이용권 확인", () => {
    expect(chargeGate(row(), 1)).toBe("check_access");
    expect(chargeGate(row({ ledger_reversed_at: "t" }), 1)).toBe(
      "check_access",
    );
  });

  it("1단계 차감 상태는 통과", () => {
    expect(chargeGate(row({ ledger_id: "L1" }), 1)).toBe("none");
  });

  it.each([2, 5, 8] as const)(
    "%i단계 미차감이고 열려 있으면 늦은 차감",
    (s) => {
      expect(chargeGate(row(), s)).toBe("late_charge");
      expect(chargeGate(row({ status: "in_progress" }), s)).toBe("late_charge");
    },
  );

  it.each(["completed", "archived"] as const)(
    "2단계 이상 미차감이고 %s 면 거절",
    (status) => {
      expect(chargeGate(row({ status }), 2)).toBe("refuse_closed");
      expect(
        chargeGate(
          row({ status, ledger_id: "L1", ledger_reversed_at: "t" }),
          3,
        ),
      ).toBe("refuse_closed");
    },
  );

  it("2단계 이상 차감 상태는 통과", () => {
    expect(chargeGate(row({ ledger_id: "L1" }), 4)).toBe("none");
    expect(chargeGate(row({ ledger_id: "L1", status: "completed" }), 8)).toBe(
      "none",
    );
  });
});

describe("interpretTerminate", () => {
  it("성공 응답은 needsReverse 를 그대로 싣는다", () => {
    expect(
      interpretTerminate({ ok: true, needsReverse: true, ledgerId: "L1" }),
    ).toEqual({ ok: true, reason: "terminated", needsReverse: true });
    expect(interpretTerminate({ ok: true, needsReverse: false })).toEqual({
      ok: true,
      reason: "terminated",
      needsReverse: false,
    });
  });

  it("거절 응답은 사유를 싣고 되돌리지 않는다", () => {
    expect(interpretTerminate({ ok: false, reason: "not_open" })).toEqual({
      ok: false,
      reason: "not_open",
      needsReverse: false,
    });
  });

  it("모양이 깨졌으면 던진다", () => {
    expect(() => interpretTerminate(null)).toThrow();
    expect(() => interpretTerminate({ ok: true })).toThrow();
  });
});
