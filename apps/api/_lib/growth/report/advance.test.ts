import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claimStep: vi.fn(),
  completeReport: vi.fn(),
  consumeCredit: vi.fn(),
  finishStep: vi.fn(),
  loadCarried: vi.fn(),
  loadContextInputs: vi.fn(),
  loadPreviousCompleted: vi.fn(),
  loadReportRow: vi.fn(),
  reverseCredit: vi.fn(),
  terminateReportRpc: vi.fn(),
  runStep: vi.fn(),
  hasPaidServiceAccess: vi.fn(),
  notifyGrowthReportDone: vi.fn(),
  isSchoolmentorSite: vi.fn(),
  checkTenantStart: vi.fn(),
}));
vi.mock("#api/_lib/growth/report/notify.js", () => ({
  notifyGrowthReportDone: mocks.notifyGrowthReportDone,
}));

vi.mock("#api/_lib/growth/report/reportDb.js", () => ({
  claimStep: mocks.claimStep,
  completeReport: mocks.completeReport,
  consumeCredit: mocks.consumeCredit,
  finishStep: mocks.finishStep,
  loadCarried: mocks.loadCarried,
  loadContextInputs: mocks.loadContextInputs,
  loadPreviousCompleted: mocks.loadPreviousCompleted,
  loadReportRow: mocks.loadReportRow,
  reverseCredit: mocks.reverseCredit,
  terminateReportRpc: mocks.terminateReportRpc,
}));
vi.mock("#api/_lib/growth/report/runStep.js", () => ({
  runStep: mocks.runStep,
}));
vi.mock("#api/_lib/serviceAccess.js", () => ({
  SERVICE_CONFIGS: { growth: { service_key: "growth" } },
  hasPaidServiceAccess: mocks.hasPaidServiceAccess,
}));

vi.mock("#api/_lib/site.js", () => ({
  isSchoolmentorSite: mocks.isSchoolmentorSite,
}));
vi.mock("#api/_lib/tenantUsage.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("#api/_lib/tenantUsage.js")>()),
  checkTenantStart: mocks.checkTenantStart,
}));

import { nonPremiumDb, usageDb } from "#api/_lib/fakeSupabase.testkit.js";
import { advanceStep } from "#api/_lib/growth/report/advance.js";
import type { ReportDbRow } from "#api/_lib/growth/report/reportDb.js";
import type { RunStepDeps } from "#api/_lib/growth/report/runStep.js";
import { emptyStepRecord } from "#api/_lib/growth/report/stepState.js";
import type { StepNumber } from "#api/_lib/growth/report/types.js";

const db = nonPremiumDb() as never;
const deps = {
  callStructured: vi.fn(),
  now: () => "2026-10-06T00:00:00.000Z",
  startedAt: Date.now(),
};

function makeRow(over: Partial<ReportDbRow> = {}): ReportDbRow {
  return {
    id: "r1",
    status: "in_progress",
    ledger_id: null,
    ledger_reversed_at: null,
    step_state: { steps: {} },
    ...over,
  } as unknown as ReportDbRow;
}

const okResult = { ok: true, step: 1, output: {}, patch: {}, extraAttempts: 0 };
const failResult = (failure: string) => ({
  ok: false,
  step: 3,
  issues: [{ code: "x", message: "m" }],
  extraAttempts: 1,
  failure,
});

function stateWith(step: StepNumber, attempts: number) {
  return {
    steps: { [step]: { ...emptyStepRecord(), status: "failed", attempts } },
  };
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.isSchoolmentorSite.mockReturnValue(false);
  mocks.checkTenantStart.mockResolvedValue(null);
  mocks.hasPaidServiceAccess.mockResolvedValue({ allowed: true, reason: null });
  mocks.claimStep.mockResolvedValue({ kind: "claimed", attempts: 1 });
  mocks.loadContextInputs.mockResolvedValue({});
  mocks.loadPreviousCompleted.mockResolvedValue(null);
  mocks.loadCarried.mockResolvedValue([]);
  mocks.finishStep.mockResolvedValue(true);
  mocks.loadReportRow.mockResolvedValue(makeRow({ ledger_id: "L1" }));
  mocks.terminateReportRpc.mockResolvedValue({
    ok: true,
    reason: "terminated",
    needsReverse: false,
  });
  mocks.reverseCredit.mockResolvedValue({ status: "reversed", reversed: true });
  mocks.runStep.mockResolvedValue(okResult);
});

describe("advanceStep 차감 게이트", () => {
  it("1단계 미차감인데 이용권이 없으면 선점 전에 no_entitlement", async () => {
    mocks.hasPaidServiceAccess.mockResolvedValue({
      allowed: false,
      reason: "none",
    });
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(out.kind).toBe("no_entitlement");
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });

  it("2단계 미차감이고 닫힌 회차면 차감하지 않고 locked claim_error", async () => {
    const out = await advanceStep(
      db,
      "u",
      makeRow({ status: "archived" }),
      2,
      deps,
    );
    expect(out).toMatchObject({
      kind: "claim_error",
      claim: { kind: "locked" },
      terminal: false,
    });
    expect(mocks.consumeCredit).not.toHaveBeenCalled();
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });

  it("2단계 늦은 차감이 거절되면 no_entitlement", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "quota_exhausted",
      charged: false,
    });
    const out = await advanceStep(db, "u", makeRow(), 2, deps);
    expect(out).toEqual({ kind: "no_entitlement", reason: "quota_exhausted" });
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });

  it("2단계 늦은 차감이 성공하면 진행하고 charged true", async () => {
    mocks.consumeCredit.mockResolvedValue({ status: "charged", charged: true });
    mocks.runStep.mockResolvedValue({ ...okResult, step: 2 });
    const out = await advanceStep(db, "u", makeRow(), 2, deps);
    expect(out).toMatchObject({ kind: "ok", charged: true });
  });
});

describe("advanceStep 성공 경로", () => {
  it("1단계 성공 후 차감하고 charged 를 싣는다", async () => {
    mocks.consumeCredit.mockResolvedValue({ status: "charged", charged: true });
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(out).toMatchObject({ kind: "ok", charged: true });
    expect(mocks.consumeCredit).toHaveBeenCalledTimes(1);
  });

  it("1단계 차감 거절은 진행을 막지 않고 charged false", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "quota_exhausted",
      charged: false,
    });
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(out).toMatchObject({ kind: "ok", charged: false });
  });

  it("차감된 회차의 3단계는 charged 를 싣지 않는다", async () => {
    const out = await advanceStep(
      db,
      "u",
      makeRow({ ledger_id: "L1" }),
      3,
      deps,
    );
    expect(out.kind).toBe("ok");
    expect("charged" in out).toBe(false);
  });

  it("finishStep 이 false 면 superseded", async () => {
    mocks.finishStep.mockResolvedValue(false);
    const out = await advanceStep(
      db,
      "u",
      makeRow({ ledger_id: "L1" }),
      3,
      deps,
    );
    expect(out.kind).toBe("superseded");
  });

  it("이미 성공한 단계는 done", async () => {
    mocks.claimStep.mockResolvedValue({ kind: "done" });
    const out = await advanceStep(
      db,
      "u",
      makeRow({ ledger_id: "L1" }),
      3,
      deps,
    );
    expect(out.kind).toBe("done");
    expect(mocks.runStep).not.toHaveBeenCalled();
  });
});

describe("advanceStep 8단계", () => {
  const completion = { sections: [], planRows: [], profile: {} };
  const row8 = makeRow({ ledger_id: "L1" });

  it("완료되면 completion 을 싣는다", async () => {
    mocks.runStep.mockResolvedValue({ ...okResult, step: 8, completion });
    mocks.completeReport.mockResolvedValue({
      ok: true,
      reason: "completed",
      issuedAt: "t",
      planItemCount: 4,
    });
    const out = await advanceStep(db, "u", row8, 8, deps);
    expect(out).toMatchObject({
      kind: "ok",
      completion: { issuedAt: "t", planItemCount: 4 },
    });
  });

  it("완료되면 학생 id 와 회차 id 로 학부모 알림을 부른다", async () => {
    mocks.runStep.mockResolvedValue({ ...okResult, step: 8, completion });
    mocks.completeReport.mockResolvedValue({
      ok: true,
      reason: "completed",
      issuedAt: "t",
      planItemCount: 4,
    });
    mocks.notifyGrowthReportDone.mockResolvedValue({ sent: true, count: 1 });
    await advanceStep(db, "u", row8, 8, deps);
    expect(mocks.notifyGrowthReportDone).toHaveBeenCalledWith(db, "u", "r1");
  });

  it("알림이 던져도 결과는 그대로 ok", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.runStep.mockResolvedValue({ ...okResult, step: 8, completion });
    mocks.completeReport.mockResolvedValue({
      ok: true,
      reason: "completed",
      issuedAt: "t",
      planItemCount: 4,
    });
    mocks.notifyGrowthReportDone.mockRejectedValue(new Error("boom"));
    const out = await advanceStep(db, "u", row8, 8, deps);
    expect(out).toMatchObject({ kind: "ok", completion: { planItemCount: 4 } });
  });

  it("알림이 5초 넘게 걸려도 advanceStep 은 5초 안에 ok 를 돌려주고 경고한다", async () => {
    vi.useFakeTimers();
    try {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      mocks.runStep.mockResolvedValue({ ...okResult, step: 8, completion });
      mocks.completeReport.mockResolvedValue({
        ok: true,
        reason: "completed",
        issuedAt: "t",
        planItemCount: 4,
      });
      mocks.notifyGrowthReportDone.mockReturnValue(new Promise(() => {}));
      let out: unknown;
      const p = advanceStep(db, "u", row8, 8, deps).then((o) => {
        out = o;
      });
      await vi.advanceTimersByTimeAsync(5000);
      await p;
      expect(out).toMatchObject({ kind: "ok" });
      expect(warn).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("already_completed 면 알림 없이 done", async () => {
    mocks.runStep.mockResolvedValue({ ...okResult, step: 8, completion });
    mocks.completeReport.mockResolvedValue({
      ok: true,
      reason: "already_completed",
    });
    const out = await advanceStep(db, "u", row8, 8, deps);
    expect(out.kind).toBe("done");
    expect(mocks.notifyGrowthReportDone).not.toHaveBeenCalled();
  });

  it("not_ready 면 선점을 닫고 not_ready", async () => {
    mocks.runStep.mockResolvedValue({ ...okResult, step: 8, completion });
    mocks.completeReport.mockResolvedValue({ ok: false, reason: "not_ready" });
    const out = await advanceStep(db, "u", row8, 8, deps);
    expect(out.kind).toBe("not_ready");
    expect(mocks.finishStep).toHaveBeenCalledWith(
      db,
      "u",
      "r1",
      8,
      false,
      {},
      expect.any(Array),
      0,
    );
  });

  it("그 밖의 거절은 superseded", async () => {
    mocks.runStep.mockResolvedValue({ ...okResult, step: 8, completion });
    mocks.completeReport.mockResolvedValue({ ok: false, reason: "other" });
    const out = await advanceStep(db, "u", row8, 8, deps);
    expect(out.kind).toBe("superseded");
  });
});

describe("advanceStep 실패와 종결", () => {
  const charged = makeRow({ ledger_id: "L1" });

  it("컨텍스트 조립이 던지면 context_error 로 선점을 닫는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.loadContextInputs.mockRejectedValue(new Error("boom"));
    const out = await advanceStep(db, "u", charged, 3, deps);
    expect(out.kind).toBe("context_error");
    expect(mocks.finishStep).toHaveBeenCalledWith(
      db,
      "u",
      "r1",
      3,
      false,
      {},
      [expect.objectContaining({ code: "context_error" })],
      0,
    );
  });

  it("일반 실패는 종결하지 않는다", async () => {
    mocks.runStep.mockResolvedValue(failResult("validation"));
    mocks.loadReportRow.mockResolvedValue(
      makeRow({ ledger_id: "L1", step_state: stateWith(3, 2) }),
    );
    const out = await advanceStep(db, "u", charged, 3, deps);
    expect(out).toMatchObject({
      kind: "failure",
      failure: "validation",
      terminal: false,
    });
    expect(mocks.terminateReportRpc).not.toHaveBeenCalled();
  });

  describe("같은 검증 실패가 연달아 나오면 시도를 더 쓰지 않는다", () => {
    const unknown = (message: string, path = "1-6") => ({
      code: "unknown_evidence",
      path,
      message,
    });
    const failWith = (issues: ReturnType<typeof unknown>[]) => ({
      ...failResult("validation"),
      step: 4,
      issues,
    });
    const rowAfterFailure = (issues: ReturnType<typeof unknown>[]) =>
      makeRow({
        ledger_id: "L1",
        step_state: {
          steps: {
            4: { ...emptyStepRecord(), status: "failed", attempts: 2, issues },
          },
        },
      });

    it("직전 시도와 같은 코드와 경로면 종결하고 이용권을 되돌린다", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      mocks.runStep.mockResolvedValue(
        failWith([unknown('항목 "1-6" 의 근거 a17')]),
      );
      mocks.terminateReportRpc.mockResolvedValue({
        ok: true,
        reason: "terminated",
        needsReverse: true,
      });
      const out = await advanceStep(
        db,
        "u",
        rowAfterFailure([unknown('항목 "1-6" 의 근거 a18')]),
        4,
        deps,
      );
      expect(out).toMatchObject({
        kind: "failure",
        failure: "validation",
        terminal: true,
        repeated: true,
      });
      expect(mocks.terminateReportRpc).toHaveBeenCalledWith(
        db,
        "u",
        "r1",
        4,
        "4단계 같은 검증 실패 반복",
      );
      expect(mocks.reverseCredit).toHaveBeenCalledTimes(1);
    });

    it("경로가 다르면 종결하지 않는다", async () => {
      mocks.runStep.mockResolvedValue(failWith([unknown("m", "1-7")]));
      const out = await advanceStep(
        db,
        "u",
        rowAfterFailure([unknown("m", "1-6")]),
        4,
        deps,
      );
      expect(out).toMatchObject({ kind: "failure", terminal: false });
      expect(mocks.terminateReportRpc).not.toHaveBeenCalled();
    });

    it("첫 실패는 직전 기록이 없어 종결하지 않는다", async () => {
      mocks.runStep.mockResolvedValue(failWith([unknown("m")]));
      const out = await advanceStep(
        db,
        "u",
        makeRow({ ledger_id: "L1" }),
        4,
        deps,
      );
      expect(out).toMatchObject({ kind: "failure", terminal: false });
      expect(mocks.terminateReportRpc).not.toHaveBeenCalled();
    });

    it("검증 실패가 아닌 같은 실패는 종결하지 않는다", async () => {
      mocks.runStep.mockResolvedValue({
        ...failWith([unknown("m")]),
        failure: "upstream",
      });
      const out = await advanceStep(
        db,
        "u",
        rowAfterFailure([unknown("m")]),
        4,
        deps,
      );
      expect(out).toMatchObject({ kind: "failure", terminal: false });
    });
  });

  it("실패 기록이 superseded 면 종결 판정을 하지 않는다", async () => {
    mocks.runStep.mockResolvedValue(failResult("fatal"));
    mocks.finishStep.mockResolvedValue(false);
    const out = await advanceStep(db, "u", charged, 3, deps);
    expect(out.kind).toBe("superseded");
    expect(mocks.terminateReportRpc).not.toHaveBeenCalled();
  });

  it("fatal 은 종결하고 needsReverse 일 때만 되돌린다", async () => {
    mocks.runStep.mockResolvedValue(failResult("fatal"));
    mocks.terminateReportRpc.mockResolvedValue({
      ok: true,
      reason: "terminated",
      needsReverse: true,
    });
    const out = await advanceStep(db, "u", charged, 3, deps);
    expect(out).toMatchObject({ kind: "failure", terminal: true });
    expect(mocks.terminateReportRpc).toHaveBeenCalledWith(
      db,
      "u",
      "r1",
      3,
      "3단계 복구 불가 오류",
    );
    expect(mocks.reverseCredit).toHaveBeenCalledTimes(1);
  });

  it("needsReverse 가 false 면 되돌리지 않는다", async () => {
    mocks.runStep.mockResolvedValue(failResult("fatal"));
    await advanceStep(db, "u", charged, 3, deps);
    expect(mocks.reverseCredit).not.toHaveBeenCalled();
  });

  it("시도 상한 선점은 종결 RPC 를 쓰고 terminal claim_error", async () => {
    mocks.claimStep.mockResolvedValue({ kind: "exhausted", attempts: 10 });
    const out = await advanceStep(db, "u", charged, 3, deps);
    expect(out).toMatchObject({
      kind: "claim_error",
      claim: { kind: "exhausted" },
      terminal: true,
    });
    expect(mocks.terminateReportRpc).toHaveBeenCalledWith(
      db,
      "u",
      "r1",
      3,
      "3단계 시도 상한 초과",
    );
  });

  it("그 밖의 선점 거절은 종결하지 않는다", async () => {
    mocks.claimStep.mockResolvedValue({ kind: "running" });
    const out = await advanceStep(db, "u", charged, 3, deps);
    expect(out).toMatchObject({ kind: "claim_error", terminal: false });
    expect(mocks.terminateReportRpc).not.toHaveBeenCalled();
  });

  it("실행 중 예외는 선점을 닫고 다시 던진다", async () => {
    mocks.runStep.mockRejectedValue(new Error("x"));
    await expect(advanceStep(db, "u", charged, 3, deps)).rejects.toThrow("x");
    expect(mocks.finishStep).toHaveBeenCalledWith(
      db,
      "u",
      "r1",
      3,
      false,
      {},
      [expect.objectContaining({ code: "internal" })],
      0,
    );
  });
});

describe("advanceStep 계기판 기록", () => {
  /** 받은 자식 핸들에 행 하나를 기록하는 가짜 callStructured. */
  const tracedDeps = {
    ...deps,
    callStructured: (async (
      _system: string,
      _user: unknown,
      options: { telemetry?: { recordCall: (e: unknown) => void } } = {},
    ) => {
      options.telemetry?.recordCall({
        kind: "generate",
        model: "m",
        startedAt: 0,
        latencyMs: 1,
        transportAttempt: 1,
        status: "ok",
      });
      return { text: "{}", finishReason: "STOP" };
    }) as unknown as typeof deps.callStructured,
  };
  const bundle = {
    system: "S",
    user: "U",
    responseSchema: {} as never,
    maxOutputTokens: 10,
    callInfo: {
      step: 3 as const,
      kind: "step" as const,
      sectionId: null,
      batchIndex: null,
      attempt: 0 as const,
    },
  };
  const callOnce = (d: RunStepDeps) =>
    d.callModel(bundle, new AbortController().signal);
  const makeDb = () => {
    const insert = vi.fn(async (_rows: unknown) => ({ error: null }));
    const base = nonPremiumDb();
    const from = vi.fn((_table: string) => ({ insert }));
    // 차감 기준이 읽는 growth_reports, tenant_usage_events 는 기록이 없는 가짜가 답한다.
    const db = {
      ...base,
      from: (table: string) =>
        table === "ai_model_calls" ? from(table) : base.from(table),
    };
    return { db: db as never, insert, from };
  };

  it("runStep 에는 계기판 필드 없이 callModel 만 넘기고 그 호출 행을 성공 뒤 한 번 내보낸다", async () => {
    const t = makeDb();
    mocks.runStep.mockImplementation(async (_s, _c, _o, d) => {
      expect("telemetry" in d).toBe(false);
      await callOnce(d);
      return okResult;
    });
    await advanceStep(t.db, "u", makeRow({ ledger_id: "L1" }), 3, tracedDeps);
    expect(t.from).toHaveBeenCalledWith("ai_model_calls");
    expect(t.insert).toHaveBeenCalledTimes(1);
    const rows = t.insert.mock.calls[0]?.[0] as Record<string, unknown>[];
    expect(rows[0]).toMatchObject({
      service: "growth",
      feature: "report_step",
      step: "3",
      call_key: "step",
      attempt: 1,
      target_kind: "growth_report",
      profile_id: "u",
    });
  });

  it("실패 결과에도 한 번 내보낸다", async () => {
    const t = makeDb();
    mocks.runStep.mockImplementation(async (_s, _c, _o, d) => {
      await callOnce(d);
      return failResult("validation");
    });
    await advanceStep(t.db, "u", makeRow({ ledger_id: "L1" }), 3, tracedDeps);
    expect(t.insert).toHaveBeenCalledTimes(1);
  });

  it("실행 중 예외로 끝나도 한 번 내보내고 예외는 그대로 던진다", async () => {
    const t = makeDb();
    mocks.runStep.mockImplementation(async (_s, _c, _o, d) => {
      await callOnce(d);
      throw new Error("x");
    });
    await expect(
      advanceStep(t.db, "u", makeRow({ ledger_id: "L1" }), 3, tracedDeps),
    ).rejects.toThrow("x");
    expect(t.insert).toHaveBeenCalledTimes(1);
  });

  it("모델을 부르지 않은 단계는 insert 하지 않는다", async () => {
    const t = makeDb();
    await advanceStep(t.db, "u", makeRow({ ledger_id: "L1" }), 2, deps);
    expect(t.insert).not.toHaveBeenCalled();
  });
});

describe("advanceStep 스쿨멘토 시작 확인", () => {
  beforeEach(() => mocks.isSchoolmentorSite.mockReturnValue(true));

  it("1단계는 모델 호출 전에 센 뒤 진행하고 성공 뒤 다시 세지 않는다", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "charged",
      charged: true,
      tenantReason: null,
    });
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(mocks.consumeCredit).toHaveBeenCalledTimes(1);
    expect(mocks.consumeCredit).toHaveBeenCalledWith(db, "u", "r1", "tenant");
    expect(mocks.consumeCredit.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.runStep.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mocks.checkTenantStart).not.toHaveBeenCalled();
    expect(out).toMatchObject({ kind: "ok", charged: true });
  });

  it("한도에 걸리면 선점한 단계를 닫고 tenantReason 을 달아 no_entitlement", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "quota_exhausted",
      charged: false,
      tenantReason: "month_cap",
    });
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(out).toEqual({
      kind: "no_entitlement",
      reason: "month_cap",
      tenantReason: "month_cap",
    });
    expect(mocks.finishStep).toHaveBeenCalledWith(
      db,
      "u",
      "r1",
      1,
      false,
      {},
      expect.any(Array),
      0,
    );
    expect(mocks.runStep).not.toHaveBeenCalled();
  });

  it.each([
    ["running", { kind: "running" }],
    ["locked", { kind: "locked" }],
    ["exhausted", { kind: "exhausted", attempts: 10 }],
  ])("선점이 %s 로 거절되면 시작을 세지 않는다", async (_n, claim) => {
    mocks.claimStep.mockResolvedValue(claim);
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(out.kind).toBe("claim_error");
    expect(mocks.consumeCredit).not.toHaveBeenCalled();
  });

  it("선점한 뒤에 세고 그 뒤에 모델을 부른다", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "charged",
      charged: true,
      tenantReason: null,
    });
    await advanceStep(db, "u", makeRow(), 1, deps);
    const claimAt = mocks.claimStep.mock.invocationCallOrder[0] ?? 0;
    const consumeAt = mocks.consumeCredit.mock.invocationCallOrder[0] ?? 0;
    const runAt = mocks.runStep.mock.invocationCallOrder[0] ?? 0;
    expect(claimAt).toBeLessThan(consumeAt);
    expect(consumeAt).toBeLessThan(runAt);
  });

  it.each([
    ["running", { kind: "running" }],
    ["locked", { kind: "locked" }],
    ["exhausted", { kind: "exhausted", attempts: 10 }],
  ])(
    "2단계 선점이 %s 로 거절되면 늦은 차감을 세지 않는다",
    async (_n, claim) => {
      mocks.claimStep.mockResolvedValue(claim);
      const out = await advanceStep(db, "u", makeRow(), 2, deps);
      expect(out.kind).toBe("claim_error");
      expect(mocks.consumeCredit).not.toHaveBeenCalled();
    },
  );

  it("2단계는 선점한 뒤에 같은 키로 한 번 세고 그 뒤에 모델을 부른다", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "charged",
      charged: true,
      tenantReason: null,
    });
    mocks.runStep.mockResolvedValue({ ...okResult, step: 2 });
    const out = await advanceStep(db, "u", makeRow(), 2, deps);
    expect(mocks.consumeCredit).toHaveBeenCalledTimes(1);
    expect(mocks.consumeCredit).toHaveBeenCalledWith(db, "u", "r1", "tenant");
    const claimAt = mocks.claimStep.mock.invocationCallOrder[0] ?? 0;
    const consumeAt = mocks.consumeCredit.mock.invocationCallOrder[0] ?? 0;
    const runAt = mocks.runStep.mock.invocationCallOrder[0] ?? 0;
    expect(claimAt).toBeLessThan(consumeAt);
    expect(consumeAt).toBeLessThan(runAt);
    expect(out).toMatchObject({ kind: "ok", charged: true });
  });

  it("진입 게이트 거부 사유도 tenantReason 으로 싣는다", async () => {
    mocks.hasPaidServiceAccess.mockResolvedValue({
      allowed: false,
      reason: "catch_all",
    });
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(out).toEqual({
      kind: "no_entitlement",
      reason: "catch_all",
      tenantReason: "catch_all",
    });
    expect(mocks.checkTenantStart).not.toHaveBeenCalled();
  });

  it("2단계 늦은 차감이 이미 센 회차면 진행한다", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "already_charged",
      charged: true,
      tenantReason: null,
    });
    mocks.runStep.mockResolvedValue({ ...okResult, step: 2 });
    const out = await advanceStep(db, "u", makeRow(), 2, deps);
    expect(out).toMatchObject({ kind: "ok", charged: true });
  });

  it("2단계 늦은 차감 거절은 tenantReason 을 싣는다", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "quota_exhausted",
      charged: false,
      tenantReason: "term_cap",
    });
    const out = await advanceStep(db, "u", makeRow(), 2, deps);
    expect(out).toEqual({
      kind: "no_entitlement",
      reason: "term_cap",
      tenantReason: "term_cap",
    });
    expect(mocks.finishStep).toHaveBeenCalledWith(
      db,
      "u",
      "r1",
      2,
      false,
      {},
      expect.any(Array),
      0,
    );
    expect(mocks.runStep).not.toHaveBeenCalled();
  });
});

describe("advanceStep 위닝 2단계는 선점 전에 차감한다", () => {
  it("늦은 차감을 선점보다 먼저 하고 거절되면 선점하지 않는다", async () => {
    mocks.consumeCredit.mockResolvedValue({ status: "charged", charged: true });
    mocks.runStep.mockResolvedValue({ ...okResult, step: 2 });
    await advanceStep(db, "u", makeRow(), 2, deps);
    expect(mocks.consumeCredit.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.claimStep.mock.invocationCallOrder[0] ?? 0,
    );
  });
});

describe("advanceStep 위닝은 시작 확인을 하지 않는다", () => {
  it("checkTenantStart 를 부르지 않고 거부 응답에 tenantReason 이 없다", async () => {
    mocks.hasPaidServiceAccess.mockResolvedValue({
      allowed: false,
      reason: "period_expired",
    });
    const out = await advanceStep(db, "u", makeRow(), 1, deps);
    expect(out).toEqual({ kind: "no_entitlement", reason: "period_expired" });
    expect(Object.keys(out)).not.toContain("tenantReason");
    mocks.hasPaidServiceAccess.mockResolvedValue({
      allowed: true,
      reason: null,
    });
    await advanceStep(db, "u", makeRow(), 1, deps);
    expect(mocks.checkTenantStart).not.toHaveBeenCalled();
  });
});

describe("advanceStep 읽기 겹치기", () => {
  it("8단계는 직전 회차를 한 번만 읽어 컨텍스트와 이월 항목이 함께 쓴다", async () => {
    mocks.loadPreviousCompleted.mockResolvedValue({ id: "p1" });
    mocks.loadCarried.mockResolvedValue([{ id: "c1" }]);
    await advanceStep(db, "u", makeRow({ ledger_id: "L1" }), 8, deps);
    expect(mocks.loadPreviousCompleted).toHaveBeenCalledTimes(1);
    expect(mocks.loadCarried).toHaveBeenCalledWith(db, "u", "p1");
    const previous = mocks.loadContextInputs.mock.calls[0]?.[4];
    expect(await previous).toEqual({ id: "p1" });
  });

  it("8단계 이월 항목 읽기는 컨텍스트 조립이 끝나기 전에 시작한다", async () => {
    let releaseContext: (value: unknown) => void = () => {};
    mocks.loadContextInputs.mockReturnValue(
      new Promise((resolve) => {
        releaseContext = resolve;
      }),
    );
    const pending = advanceStep(db, "u", makeRow({ ledger_id: "L1" }), 8, deps);
    await vi.waitFor(() => expect(mocks.loadCarried).toHaveBeenCalled());
    releaseContext({});
    await pending;
  });

  it("컨텍스트 조립이 실패하면 이월 항목 읽기가 실패해도 context_error 가 응답이다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.loadContextInputs.mockRejectedValue(new Error("context down"));
    mocks.loadCarried.mockRejectedValue(new Error("carried down"));
    const out = await advanceStep(
      db,
      "u",
      makeRow({ ledger_id: "L1" }),
      8,
      deps,
    );
    expect(out.kind).toBe("context_error");
  });

  it("완료 알림을 기다리는 동안 단계 상태 읽기를 함께 시작한다", async () => {
    mocks.runStep.mockResolvedValue({
      ...okResult,
      step: 8,
      completion: { sections: [], planRows: [], profile: {} },
    });
    mocks.completeReport.mockResolvedValue({
      ok: true,
      reason: "completed",
      issuedAt: "t",
      planItemCount: 4,
    });
    let releaseNotify: (value: unknown) => void = () => {};
    mocks.notifyGrowthReportDone.mockReturnValue(
      new Promise((resolve) => {
        releaseNotify = resolve;
      }),
    );
    mocks.loadReportRow.mockClear();
    const pending = advanceStep(db, "u", makeRow({ ledger_id: "L1" }), 8, deps);
    await vi.waitFor(() =>
      expect(mocks.notifyGrowthReportDone).toHaveBeenCalled(),
    );
    await vi.waitFor(() => expect(mocks.loadReportRow).toHaveBeenCalled());
    releaseNotify({ sent: true, count: 1 });
    expect((await pending).kind).toBe("ok");
  });
});

describe("advanceStep 이후 단계의 차감 기준", () => {
  const run = async (usage: unknown, ledgerId: string | null = null) => {
    mocks.consumeCredit.mockResolvedValue({ status: "charged", charged: true });
    mocks.runStep.mockResolvedValue({ ...okResult, step: 2 });
    return advanceStep(
      usage as never,
      "u",
      makeRow({ ledger_id: ledgerId }),
      2,
      deps,
    );
  };

  it.each([
    { name: "위닝 일반 회원은 개인 이용권으로 센다", charged: ["personal"] },
    {
      name: "프리미엄 기간 안의 새 회차는 기관 한도로 센다",
      inPeriod: true,
      charged: ["tenant"],
    },
    {
      name: "프리미엄 기간 밖에서도 기관으로 센 회차는 기관 한도를 따른다",
      counted: true,
      charged: ["tenant"],
    },
    {
      name: "프리미엄 기간 안에서도 개인으로 차감한 회차는 다시 세지 않는다",
      inPeriod: true,
      ledgerId: "l1",
      charged: [],
    },
  ])("$name", async ({ inPeriod, counted, ledgerId = null, charged }) => {
    const usage = usageDb({
      inPeriod,
      tables: {
        growth_reports: [
          {
            id: "r1",
            profile_id: "u",
            ledger_id: ledgerId,
            ledger_reversed_at: null,
          },
        ],
        tenant_usage_events: counted
          ? [
              {
                id: "e1",
                profile_id: "u",
                source_kind: "growth_report",
                source_id: "r1",
              },
            ]
          : [],
      },
    });

    await run(usage, ledgerId);

    expect(mocks.consumeCredit.mock.calls.map((c) => c[3])).toEqual(charged);
  });

  it("스쿨멘토는 DB 를 읽지 않고 기관 한도로 센다", async () => {
    mocks.isSchoolmentorSite.mockReturnValue(true);
    const read = vi.fn(() => {
      throw new Error("읽으면 안 된다");
    });

    await run({ from: read, rpc: read });

    expect(mocks.consumeCredit.mock.calls.map((c) => c[3])).toEqual(["tenant"]);
    expect(read).not.toHaveBeenCalled();
  });

  it("판정을 못 읽으면 던지고 차감도 선점도 하지 않는다", async () => {
    const failing = {
      from: usageDb().from,
      rpc: async () => ({ data: null, error: { message: "boom" } }),
    };

    await expect(run(failing)).rejects.toThrow("boom");

    expect(mocks.consumeCredit).not.toHaveBeenCalled();
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });
});
