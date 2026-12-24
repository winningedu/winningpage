import { describe, expect, it, vi } from "vitest";
import { createAiTrace } from "#api/_lib/ai/telemetry/trace.js";
import {
  buildStepPrompt,
  stepSectionIds,
} from "#api/_lib/growth/report/prompts.js";
import { callModelWith } from "#api/_lib/growth/report/reportBody.js";
import {
  type RunStepDeps,
  readStored,
  runStep,
  type StoredOutputs,
} from "#api/_lib/growth/report/runStep.js";
import type {
  ContextActivity,
  ReportContext,
} from "#api/_lib/growth/report/types.js";
import { expectedSectionIds, NO_DATA_TEXT } from "#api/_lib/growth/sections.js";
import type { SectionItem } from "#api/_lib/growth/types.js";
import { validateStep } from "#api/_lib/growth/validation.js";
import type { AiTrace } from "#api/_lib/types.js";

function activity(id: string, over: Partial<ContextActivity> = {}) {
  return {
    id,
    sourceProgram: "manual",
    gradeLabel: "고1",
    semester: 1,
    subjectGroup: "과학",
    subject: "물리",
    topic: "열 전달",
    text: `${id} 본문`,
    group: "curricular",
    ...over,
  } as ContextActivity;
}

function makeContext(over: Partial<ReportContext> = {}): ReportContext {
  const activities = [activity("a1"), activity("a2"), activity("a3")];
  return {
    reportId: "r1",
    profileId: "p1",
    track: "고2",
    currentGrade: "고2",
    range: { semesters: ["고1-1", "고1-2", "고2-1"], description: "범위" },
    omitted: { ids: [], reasons: [] },
    expectedSectionIds: [],
    noFirstYearData: false,
    activities,
    evidenceIds: activities.map((a) => a.id),
    survey: { career: "물리학자" },
    profile: {
      schoolType: null,
      grade: "고2",
      semester: 1,
      career: "물리학자",
      admissionYear: null,
    },
    grades: { system: null, semesters: [], note: null },
    universities: [],
    previousNarrative: null,
    nowIso: "2026-10-06T00:00:00.000Z",
    ...over,
  };
}

const emptyStored = (over: Partial<StoredOutputs> = {}): StoredOutputs => ({
  signals: null,
  narrative_theme: null,
  grade_subthemes: null,
  stage: null,
  consistency: null,
  axis_scores: null,
  sections: [],
  planDraft: null,
  ...over,
});

type ModelReply = Awaited<ReturnType<RunStepDeps["callModel"]>>;
const reply = (
  text: string,
  finishReason: string | null = "STOP",
): ModelReply => ({
  text,
  finishReason,
});

const deps = (over: Partial<RunStepDeps> = {}): RunStepDeps => ({
  callModel: vi.fn(async () => {
    throw new Error("모델을 부르면 안 된다");
  }),
  now: () => "2026-10-06T00:00:00.000Z",
  budgetMs: 10_000,
  ...over,
});

describe("1단계", () => {
  it("활동이 0건이면 모델을 부르지 않고 빈 신호로 끝낸다", async () => {
    const d = deps();
    const r = await runStep(
      1,
      makeContext({ activities: [], evidenceIds: [] }),
      emptyStored({ signals: { classification: { x: 1 } } }),
      d,
    );
    expect(d.callModel).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, step: 1, extraAttempts: 0 });
    if (r.ok)
      expect(r.patch).toEqual({
        signals: { classification: { x: 1 }, byActivity: [] },
      });
  });
});

describe("2단계", () => {
  it("모델 없이 분류를 signals.classification 에 합친다", async () => {
    const d = deps();
    const r = await runStep(
      2,
      makeContext(),
      emptyStored({ signals: { byActivity: [] } }),
      d,
    );
    expect(d.callModel).not.toHaveBeenCalled();
    if (!r.ok) throw new Error("expected ok");
    const signals = r.patch.signals as Record<string, unknown>;
    expect(signals.byActivity).toEqual([]);
    expect(signals.classification).toMatchObject({
      byGroup: { curricular: 3 },
    });
    expect(Object.keys(r.patch)).toEqual(["signals"]);
  });
});

const signalJson = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    signals: [
      {
        activityId: "a1",
        axes: ["A"],
        method: "실험",
        keywords: ["열"],
        summary: "요약",
        ...extra,
      },
    ],
  });

describe("1단계 모델 호출", () => {
  it("파싱한 신호에 앱이 연계 표현을 단다", async () => {
    const linked = "물리에서 학습한 열 전달을 이번에 적용해 실험했다";
    const ctx = makeContext({
      activities: [activity("a1", { text: linked }), activity("a2")],
      evidenceIds: ["a1", "a2"],
    });
    const callModel = vi.fn(async () => reply(signalJson({ linkage: [] })));
    const r = await runStep(1, ctx, emptyStored(), deps({ callModel }));
    if (!r.ok) throw new Error(JSON.stringify(r));
    const by = (
      r.patch.signals as {
        byActivity: { activityId: string; linkage: string[] }[];
      }
    ).byActivity;
    expect(by.find((s) => s.activityId === "a1")?.linkage).toEqual([
      "subject_link",
    ]);
    expect(by.find((s) => s.activityId === "a2")?.linkage).toEqual([]);
    expect(r.extraAttempts).toBe(0);
  });
});

describe("3단계 선행 산출물", () => {
  it("signals 가 없으면 fatal missing_prior", async () => {
    const d = deps();
    const r = await runStep(3, makeContext(), emptyStored(), d);
    expect(d.callModel).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: false, failure: "fatal", extraAttempts: 0 });
    if (!r.ok) expect(r.issues[0]?.code).toBe("missing_prior");
  });
});

describe("readStored", () => {
  it("깨진 값은 null 또는 빈 배열로 정규화한다", () => {
    const r = readStored(
      emptyStored({
        signals: "oops",
        consistency: 5,
        axis_scores: { a: 1 },
        sections: "x",
        planDraft: "y",
        grade_subthemes: 3,
        narrative_theme: "주제",
      }),
    );
    expect(r).toEqual({
      signals: [],
      classification: null,
      narrative: null,
      match: null,
      consistency: null,
      axes: null,
      sections: [],
      planDraft: null,
    });
  });

  it("정상 값은 그대로 읽고 서사는 주제와 하위 주제로 조립한다", () => {
    const subthemes = [{ grade: "고1", stage: "seed", text: "기초" }];
    const consistency = { total: 1, linked: 1, percent: 100 };
    const r = readStored(
      emptyStored({
        signals: {
          byActivity: [{ activityId: "a1", axes: ["A"] }],
          match: { aligned: [], conflicting: [] },
        },
        narrative_theme: "주제",
        grade_subthemes: subthemes,
        consistency,
        axis_scores: [{ axis: "A" }],
        sections: [{ id: "1-8" }],
        planDraft: [],
      }),
    );
    expect(r.signals).toHaveLength(1);
    expect(r.narrative).toEqual({ theme: "주제", subthemes });
    expect(r.match).toEqual({ aligned: [], conflicting: [] });
    expect(r.consistency).toEqual(consistency);
    expect(r.axes).toHaveLength(1);
    expect(r.sections).toHaveLength(1);
    expect(r.planDraft).toEqual([]);
  });
});

const sec8 = (over: Record<string, unknown> = {}) => ({
  id: "1-8",
  status: "ok",
  body: [{ text: "열 전달 반복", evidence_ids: ["a1"] }],
  evidence_ids: ["a1"],
  ...over,
});
const narrativeJson = (sections: unknown[] = [sec8()]) =>
  JSON.stringify({
    narrative: {
      theme: "열과 에너지 흐름",
      subthemes: [
        { grade: "고1", stage: "seed", text: "기초" },
        { grade: "고2", stage: "flower", text: "심화" },
        { grade: "고3", stage: "bloom", text: "완성" },
      ],
    },
    sections,
  });
const withSignals = emptyStored({ signals: { byActivity: [] } });

describe("3단계 모델 호출", () => {
  it("서사와 현재 학년 단계, 합친 섹션을 patch 에 담는다", async () => {
    const existing = {
      id: "1-1",
      title: "학생 프로필",
      format: "table",
      badge: "fact",
      status: "ok",
      evidence_ids: [],
      body: {},
    };
    const callModel = vi.fn(async () => reply(narrativeJson()));
    const r = await runStep(
      3,
      makeContext(),
      { ...withSignals, sections: [existing] },
      deps({ callModel }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.patch).toMatchObject({
      narrative_theme: "열과 에너지 흐름",
      stage: "flower",
    });
    expect(r.patch.grade_subthemes).toHaveLength(3);
    expect((r.patch.sections as SectionItem[]).map((x) => x.id)).toEqual([
      "1-1",
      "1-8",
    ]);
    expect(r.extraAttempts).toBe(0);
  });

  it("검증 실패 뒤 한 번 재요청하고 두 번째 user 에 이전 문제를 담는다", async () => {
    const callModel = vi
      .fn<RunStepDeps["callModel"]>()
      .mockResolvedValueOnce(reply("not json"))
      .mockResolvedValueOnce(reply(narrativeJson()));
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(callModel.mock.calls.map((c) => c[0].callInfo)).toEqual([
      { step: 3, kind: "step", sectionId: null, batchIndex: null, attempt: 0 },
      { step: 3, kind: "step", sectionId: null, batchIndex: null, attempt: 1 },
    ]);
    expect(r).toMatchObject({ ok: true, extraAttempts: 1 });
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(callModel.mock.calls[0]?.[0].user).not.toContain("이전 응답의 문제");
    expect(callModel.mock.calls[1]?.[0].user).toContain("이전 응답의 문제");
  });

  it("재요청에 직전 문제 코드를 사유로 넘기고 결과마다 annotate 를 부른다", async () => {
    const annotate = vi.fn();
    const callModel = vi
      .fn<RunStepDeps["callModel"]>()
      .mockResolvedValueOnce({ ...reply("{", "MAX_TOKENS"), annotate })
      .mockResolvedValueOnce({ ...reply("not json"), annotate });
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(r).toMatchObject({ ok: false, failure: "validation" });
    expect(callModel.mock.calls[0]?.[2]?.retryReason ?? null).toBeNull();
    expect(callModel.mock.calls[1]?.[2]).toEqual({ retryReason: "truncated" });
    expect(annotate.mock.calls).toEqual([
      [{ validation: "failed", issueCodes: ["truncated"] }],
      [{ validation: "failed", issueCodes: ["invalid_json"] }],
    ]);
  });

  it("검증까지 통과한 호출은 annotate ok 를 받는다", async () => {
    const annotate = vi.fn();
    const callModel = vi.fn(async () => ({
      ...reply(narrativeJson()),
      annotate,
    }));
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(r.ok).toBe(true);
    expect(annotate.mock.calls).toEqual([[{ validation: "ok" }]]);
  });

  it("두 번 실패하면 validation 과 extraAttempts 1", async () => {
    const callModel = vi.fn(async () => reply("not json"));
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({
      ok: false,
      failure: "validation",
      extraAttempts: 1,
    });
    if (!r.ok) expect(r.issues[0]?.code).toBe("invalid_json");
  });

  it("출력 한도로 잘린 응답은 파싱하지 않고 truncated 로 재요청하며 메모를 담는다", async () => {
    const callModel = vi
      .fn<RunStepDeps["callModel"]>()
      .mockResolvedValueOnce(reply("{", "MAX_TOKENS"))
      .mockResolvedValueOnce(reply(narrativeJson()));
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(r).toMatchObject({ ok: true, extraAttempts: 1 });
    const second = callModel.mock.calls[1]?.[0].user ?? "";
    expect(second).toContain("출력 한도를 넘어 잘렸다");
    expect(second).toContain("절반 이하");
  });

  it("두 번 다 잘리면 validation 실패와 truncated issue", async () => {
    const callModel = vi.fn(async () => reply("{", "MAX_TOKENS"));
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: false, failure: "validation" });
    if (!r.ok) expect(r.issues[0]?.code).toBe("truncated");
  });

  it("잘렸어도 JSON 이 우연히 완결돼 있으면 쓰지 않고 잘림으로 본다", async () => {
    const callModel = vi.fn(async () => reply(narrativeJson(), "MAX_TOKENS"));
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(r).toMatchObject({ ok: false, failure: "validation" });
  });

  it("예외는 upstream", async () => {
    const callModel = vi.fn(async () => {
      throw new Error("boom");
    });
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(r).toMatchObject({
      ok: false,
      failure: "upstream",
      extraAttempts: 0,
    });
  });

  it("재시도 중 예외도 upstream 이고 추가 호출 1건을 센다", async () => {
    const callModel = vi
      .fn<RunStepDeps["callModel"]>()
      .mockResolvedValueOnce(reply("not json"))
      .mockRejectedValueOnce(new Error("boom"));
    const r = await runStep(3, makeContext(), withSignals, deps({ callModel }));
    expect(r).toMatchObject({
      ok: false,
      failure: "upstream",
      extraAttempts: 1,
    });
  });

  it("예산 안에 끝나지 않으면 timeout", async () => {
    const callModel = vi.fn(() => new Promise<ModelReply>(() => undefined));
    const r = await runStep(
      3,
      makeContext(),
      withSignals,
      deps({ callModel, budgetMs: 20 }),
    );
    expect(r).toMatchObject({
      ok: false,
      failure: "timeout",
      extraAttempts: 0,
    });
  });

  it("첫 호출 뒤 예산이 바닥나 재시도를 못 하면 extraAttempts 0", async () => {
    let t = 0;
    const callModel = vi.fn(async () => {
      t += 20_000;
      return reply("not json");
    });
    const r = await runStep(
      3,
      makeContext(),
      withSignals,
      deps({
        callModel,
        budgetMs: 10_000,
        now: () => new Date(Date.UTC(2026, 9, 6) + t).toISOString(),
      }),
    );
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({
      ok: false,
      failure: "timeout",
      extraAttempts: 0,
    });
  });

  it("남은 예산이 0 이하면 호출하지 않고 timeout", async () => {
    const d = deps({ budgetMs: 0 });
    const r = await runStep(3, makeContext(), withSignals, d);
    expect(d.callModel).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: false, failure: "timeout" });
  });
});

describe("5단계", () => {
  it("분석할 활동이 0건이면 모델 없이 no_data 섹션으로 끝낸다", async () => {
    const d = deps();
    const r = await runStep(
      5,
      makeContext({ activities: [], evidenceIds: [] }),
      withSignals,
      d,
    );
    expect(d.callModel).not.toHaveBeenCalled();
    if (!r.ok) throw new Error("expected ok");
    const sections = r.patch.sections as SectionItem[];
    expect(sections.map((x) => x.id)).toEqual(["1-9", "1-10"]);
    for (const x of sections) {
      expect(x).toMatchObject({
        status: "no_data",
        evidence_ids: [],
        body: { text: NO_DATA_TEXT, reason: "분석할 활동이 없어요" },
      });
    }
    expect(r.patch.consistency).toMatchObject({ total: 0 });
  });
});

describe("5단계 모델 호출", () => {
  const sigs = [
    {
      activityId: "a1",
      axes: ["A"],
      linkage: [],
      keywords: [],
      method: null,
      summary: "s",
    },
    {
      activityId: "a2",
      axes: ["A"],
      linkage: [],
      keywords: [],
      method: null,
      summary: "s",
    },
    {
      activityId: "a3",
      axes: ["C"],
      linkage: [],
      keywords: [],
      method: null,
      summary: "s",
    },
  ];
  const only19 = JSON.stringify({
    sections: [
      {
        id: "1-9",
        status: "ok",
        body: { rows: [{ label: "고1-1", value: "연계", evidence_ids: [] }] },
        evidence_ids: [],
      },
    ],
  });
  const run5 = (
    ctx: ReturnType<typeof makeContext>,
    text: string,
    signals = sigs,
  ) =>
    runStep(
      5,
      ctx,
      emptyStored({ signals: { byActivity: signals } }),
      deps({ callModel: vi.fn(async () => reply(text)) }),
    );

  it("모델이 1-9 만 보내도 통과하고 앱이 1-10 을 만들어 붙인다", async () => {
    const ctx = makeContext();
    const { computeStep5 } = await import("#api/_lib/growth/report/compute.js");
    const { consistency } = computeStep5(ctx, sigs as never);
    const r = await run5(ctx, only19);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const sections = r.patch.sections as SectionItem[];
    expect(sections.map((x) => x.id)).toEqual(["1-9", "1-10"]);
    const item = sections.find((x) => x.id === "1-10");
    expect(item).toMatchObject({
      title: "방향 진단",
      format: "diagram",
      badge: "fact",
      status: "ok",
      formula: consistency.formula,
      evidence_ids: ["a1", "a2", "a3"],
      body: {
        percent: consistency.percent,
        formula: consistency.formula,
        verdictLabel: consistency.verdictLabel,
        linked: ["a1", "a2", "a3"],
        total: consistency.total,
        smallSample: consistency.smallSample,
        criteria: consistency.criteria,
      },
    });
    expect(r.patch.consistency).toEqual(consistency);
    // 1-9 행 근거는 앱이 그 학기 활동으로 채운다.
    const nine = sections.find((x) => x.id === "1-9");
    expect(nine?.body).toMatchObject({
      rows: [{ evidence_ids: ["a1", "a2", "a3"] }],
    });
  });

  it("모델이 1-10 을 써 보내도 무시하고 앱 값을 쓴다", async () => {
    const ctx = makeContext();
    const { computeStep5 } = await import("#api/_lib/growth/report/compute.js");
    const { consistency } = computeStep5(ctx, sigs as never);
    const model = JSON.stringify({
      formula: "엉터리",
      sections: [
        ...JSON.parse(only19).sections,
        {
          id: "1-10",
          status: "ok",
          evidence_ids: ["a1"],
          formula: "엉터리",
          body: {
            percent: 1,
            verdictLabel: "엉터리",
            linked: 99,
            text: "해석",
          },
        },
      ],
    });
    const r = await run5(ctx, model);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const item = (r.patch.sections as SectionItem[]).find(
      (x) => x.id === "1-10",
    );
    expect(item?.formula).toBe(consistency.formula);
    expect(item?.body).toEqual({
      percent: consistency.percent,
      formula: consistency.formula,
      verdictLabel: consistency.verdictLabel,
      linked: ["a1", "a2", "a3"],
      total: consistency.total,
      smallSample: consistency.smallSample,
      criteria: consistency.criteria,
    });
  });

  it("연계가 0건이면 분모 활동 전부를 1-10 근거로 둔다", async () => {
    const ctx = makeContext();
    const unlinked = sigs.map((x) => ({ ...x, axes: [] }));
    const r = await run5(ctx, only19, unlinked);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const item = (r.patch.sections as SectionItem[]).find(
      (x) => x.id === "1-10",
    );
    expect(item?.body).toMatchObject({ linked: [] });
    expect(item?.evidence_ids).toEqual(["a1", "a2", "a3"]);
  });
});

describe("6단계 축 섹션 정규화", () => {
  const sigs = [
    {
      activityId: "a1",
      axes: ["A"],
      linkage: [],
      keywords: [],
      method: null,
      summary: "s",
    },
    {
      activityId: "a2",
      axes: ["A"],
      linkage: [],
      keywords: [],
      method: null,
      summary: "s",
    },
    {
      activityId: "a3",
      axes: ["C"],
      linkage: [],
      keywords: [],
      method: null,
      summary: "s",
    },
  ];
  const bodyOf = (format: string) =>
    format === "prose"
      ? "본문"
      : format === "list"
        ? []
        : format === "table"
          ? { rows: [] }
          : {};

  it("근거 없는 축은 모델을 부르지 않고 앱이 no_data 로 확정해 한 번에 통과한다", async () => {
    const { computeStep6 } = await import("#api/_lib/growth/report/compute.js");
    const { SECTION_REGISTRY } = await import("#api/_lib/growth/sections.js");
    const ctx = makeContext({
      activities: ["a1", "a2", "a3"].map((id) =>
        activity(id, { gradeLabel: "고2" }),
      ),
    });
    const axes = computeStep6(ctx, sigs as never);
    const label = (a: string) => axes.find((x) => x.axis === a)?.verdictLabel;
    const axisRow = (a: string) => ({
      rows: [{ label: "판정", value: label(a) }],
    });
    const mk = (id: string, over: Record<string, unknown>) => {
      const def = SECTION_REGISTRY.find((d) => d.id === id);
      return {
        id,
        status: "ok",
        evidence_ids: ["a1"],
        body: bodyOf(def?.format ?? "prose"),
        ...over,
      };
    };
    const sections = [
      mk("2-1", { evidence_ids: [], body: axisRow("A") }),
      mk("2-3", { evidence_ids: ["a3"], body: axisRow("C") }),
      ...["2-6", "2-7", "2-8", "2-9", "2-10"].map((id) => mk(id, {})),
    ];
    const callModel = vi.fn(async (bundle: { user: string }) => {
      const id = /작성할 항목[^\n]*\n\[\s*\{\s*"id": "([\d-]+)"/.exec(
        bundle.user,
      )?.[1];
      return reply(
        JSON.stringify({ sections: sections.filter((x) => x.id === id) }),
      );
    });
    const r = await runStep(
      6,
      ctx,
      {
        ...emptyStored({
          signals: {
            byActivity: sigs,
            match: { aligned: [], conflicting: [] },
          },
          narrative_theme: "열 흐름",
          grade_subthemes: [{ grade: "고1", stage: "seed", text: "기초" }],
        }),
      },
      deps({ callModel }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    // 근거 활동이 있는 A, C 축 섹션과 축이 아닌 5개 섹션만 부른다.
    expect(callModel).toHaveBeenCalledTimes(7);
    const out = r.output.sections ?? [];
    const byId = (id: string) => out.find((x) => x.id === id);
    expect(byId("2-1")?.evidence_ids.sort()).toEqual(
      axes.find((x) => x.axis === "A")?.activityIds.sort(),
    );
    for (const id of ["2-2", "2-4", "2-5"])
      expect(byId(id)?.status).toBe("no_data");
    expect(out.map((x) => x.id)).toEqual([
      "2-1",
      "2-2",
      "2-3",
      "2-4",
      "2-5",
      "2-6",
      "2-7",
      "2-8",
      "2-9",
      "2-10",
    ]);
  });
});

describe("8단계", () => {
  const ready = () => {
    const ctx = makeContext({
      expectedSectionIds: [
        "1-1",
        "1-3",
        "1-4",
        "1-5",
        "1-12",
        "1-13",
        "1-14",
        "3-1",
        "3-8",
        "3-9",
        "3-10",
      ],
    });
    return { ctx };
  };

  it("선행 산출물이 없으면 fatal", async () => {
    const r = await runStep(8, makeContext(), withSignals, deps());
    expect(r).toMatchObject({ ok: false, failure: "fatal" });
  });

  it("조립 검증을 통과하면 completion 과 sections patch 를 돌려준다", async () => {
    const { ctx } = ready();
    const first = await runStep(2, ctx, withSignals, deps());
    if (!first.ok) throw new Error("step2");
    const cls = (first.patch.signals as Record<string, unknown>).classification;
    const stored = emptyStored({
      signals: { byActivity: [], classification: cls },
      consistency: await consistencyOf(ctx),
      axis_scores: await axesOf(ctx),
      planDraft: [],
    });
    const r = await runStep(8, ctx, stored, deps({ carried: [] }));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.completion?.profile.profile_id).toBe("p1");
    expect(r.completion?.planRows).toEqual([]);
    expect(r.patch.sections).toBe(r.completion?.sections);
  });

  it("5단계가 만든 1-10 을 8단계 조립이 그대로 받아 저장 patch 에 싣는다", async () => {
    const { ctx: base } = ready();
    const ctx = makeContext({
      expectedSectionIds: [...base.expectedSectionIds, "1-9", "1-10"],
    });
    const sigs = ctx.activities.map((a) => ({
      activityId: a.id,
      axes: ["A"],
      linkage: [],
      keywords: [],
      method: null,
      summary: "s",
    }));
    const model = JSON.stringify({
      sections: [
        {
          id: "1-9",
          status: "ok",
          body: { rows: [{ label: "고1-1", value: "연계", evidence_ids: [] }] },
          evidence_ids: [],
        },
      ],
    });
    const second = await runStep(
      2,
      ctx,
      emptyStored({ signals: { byActivity: sigs } }),
      deps(),
    );
    if (!second.ok) throw new Error("step2");
    let stored = emptyStored({
      signals: second.patch.signals,
      axis_scores: await axesOf(ctx),
      planDraft: [],
    });
    const fifth = await runStep(
      5,
      ctx,
      stored,
      deps({ callModel: vi.fn(async () => reply(model)) }),
    );
    if (!fifth.ok) throw new Error(JSON.stringify(fifth.issues));
    stored = { ...stored, ...fifth.patch } as StoredOutputs;
    const r = await runStep(8, ctx, stored, deps({ carried: [] }));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const item = (r.patch.sections as SectionItem[]).find(
      (x) => x.id === "1-10",
    );
    expect(item).toMatchObject({
      status: "ok",
      format: "diagram",
      formula: expect.stringContaining("%"),
      evidence_ids: ["a1", "a2", "a3"],
      body: { total: 3, linked: ["a1", "a2", "a3"] },
    });
  });

  it("검증에 실패하면 issues 를 그대로 돌려준다", async () => {
    const ctx = makeContext({ expectedSectionIds: ["3-2"] });
    const first = await runStep(2, ctx, withSignals, deps());
    if (!first.ok) throw new Error("step2");
    const stored = emptyStored({
      signals: {
        byActivity: [],
        classification: (first.patch.signals as Record<string, unknown>)
          .classification,
      },
      consistency: await consistencyOf(ctx),
      axis_scores: await axesOf(ctx),
    });
    const r = await runStep(8, ctx, stored, deps());
    expect(r).toMatchObject({
      ok: false,
      failure: "fatal",
      extraAttempts: 0,
    });
    if (!r.ok) expect(r.issues.length).toBeGreaterThan(0);
  });
});

describe("8단계 3-1 근거", () => {
  it("저장된 1-8 섹션의 근거를 3-1 이 받는다", async () => {
    const ctx = makeContext({
      expectedSectionIds: expectedSectionIds({ omit: [] }).filter(
        (id) => !/^(1-2|1-6|1-7|1-9|1-10|1-11|2-|3-[2-7]|3-1[1-3])/.test(id),
      ),
    });
    const first = await runStep(2, ctx, withSignals, deps());
    if (!first.ok) throw new Error("step2");
    const cls = (first.patch.signals as Record<string, unknown>).classification;
    const r = await runStep(
      8,
      ctx,
      emptyStored({
        signals: { byActivity: [], classification: cls },
        narrative_theme: "주제",
        grade_subthemes: [{ grade: "고1", stage: "seed", text: "기초" }],
        consistency: await consistencyOf(ctx),
        axis_scores: await axesOf(ctx),
        sections: [
          {
            id: "1-8",
            title: "반복된 문제의식",
            format: "list",
            badge: "fact",
            status: "ok",
            evidence_ids: ["a2"],
            body: [],
          },
        ],
      }),
      deps({ carried: [] }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const item = r.completion?.sections.find((x) => x.id === "3-1");
    expect(item?.evidence_ids).toEqual(["a2"]);
  });
});

describe("활동 0건 회차", () => {
  const zero = () =>
    makeContext({
      activities: [],
      evidenceIds: [],
      expectedSectionIds: expectedSectionIds({ omit: [] }),
    });

  it("모델 없이 1단계부터 8단계까지 끝까지 통과한다", async () => {
    const ctx = zero();
    const d = deps({ carried: [] });
    let stored = emptyStored();
    for (const step of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
      const r = await runStep(step, ctx, stored, d);
      if (!r.ok) throw new Error(`${step}: ${JSON.stringify(r.issues)}`);
      stored = { ...stored, ...r.patch } as StoredOutputs;
      if (step === 8) {
        expect(r.completion?.planRows).toEqual([]);
        expect(r.completion?.sections).toHaveLength(37);
        const verdict = validateStep(
          8,
          { sections: r.completion?.sections },
          {
            expectedSectionIds: ctx.expectedSectionIds,
            knownEvidenceIds: ctx.evidenceIds,
          },
        );
        expect(verdict.issues).toEqual([]);
      }
    }
    expect(d.callModel).not.toHaveBeenCalled();
    expect(stored.narrative_theme).toBeNull();
    expect(stored.grade_subthemes).toBeNull();
    expect(stored.stage).toBeNull();
    expect(stored.planDraft).toEqual([]);
    expect((stored.signals as { match: unknown }).match).toEqual({
      aligned: [],
      conflicting: [],
    });
  });

  it("3, 4, 6, 7단계 섹션은 전부 no_data 와 같은 사유를 쓴다", async () => {
    const ctx = zero();
    let stored = emptyStored({ signals: { byActivity: [] } });
    const ids: Record<number, string[]> = {};
    for (const step of [3, 4, 5, 6, 7] as const) {
      const r = await runStep(step, ctx, stored, deps());
      if (!r.ok) throw new Error(`${step}: ${JSON.stringify(r.issues)}`);
      stored = { ...stored, ...r.patch } as StoredOutputs;
      ids[step] = (r.output.sections ?? []).map((x) => x.id);
      for (const x of r.output.sections ?? []) {
        expect(x).toMatchObject({
          status: "no_data",
          evidence_ids: [],
          no_data_reason: "분석할 활동이 없어요",
        });
      }
    }
    expect(ids[3]).toEqual(["1-8"]);
    expect(ids[4]).toEqual(["1-2", "1-6", "1-7", "1-11"]);
    expect(ids[6]).toHaveLength(10);
    expect(ids[7]).toHaveLength(9);
  });
});

async function consistencyOf(ctx: ReportContext) {
  const { computeStep5 } = await import("#api/_lib/growth/report/compute.js");
  return computeStep5(ctx, []).consistency;
}
async function axesOf(ctx: ReportContext) {
  const { computeStep6 } = await import("#api/_lib/growth/report/compute.js");
  return computeStep6(ctx, []);
}

describe("활동 id 별칭 응답", () => {
  const U = [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    "33333333-3333-4333-8333-333333333333",
  ];
  const uuidPattern =
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
  const activities = U.map((id, i) => activity(id, { text: `본문 ${i + 1}` }));
  const ctx = makeContext({ activities, evidenceIds: U });
  const sigs = U.map((id, i) => ({
    activityId: id,
    axes: [i === 2 ? "C" : "A"],
    linkage: [],
    keywords: [],
    method: null,
    summary: "s",
  }));
  const withSigs = (over: Partial<StoredOutputs> = {}) =>
    emptyStored({
      signals: { byActivity: sigs },
      narrative_theme: "열 흐름",
      grade_subthemes: [{ grade: "고1", stage: "seed", text: "기초" }],
      ...over,
    });
  /** 섹션 호출이면 그 섹션 하나만 담은 응답을 낸다. 아니면 full 을 그대로 낸다. */
  const perCall = (
    sections: { id: string }[],
    otherwise: Record<string, unknown> = {},
  ) =>
    capturePer((user) => {
      const id = /작성할 항목[^\n]*\n\[\s*\{\s*"id": "([\d-]+)"/.exec(
        user,
      )?.[1];
      return id
        ? JSON.stringify({ sections: sections.filter((x) => x.id === id) })
        : JSON.stringify(otherwise);
    });
  const capturePer = (respond: (user: string) => string) => {
    const seen: string[] = [];
    const callModel = vi.fn(async (bundle: { user: string }) => {
      seen.push(bundle.user);
      return reply(respond(bundle.user));
    });
    return { seen, callModel };
  };
  const bodyOf = (format: string) =>
    format === "prose"
      ? "본문"
      : format === "list"
        ? []
        : format === "table"
          ? { rows: [] }
          : {};
  const sectionsFor = async (
    step: 6 | 7,
    over: (id: string) => Record<string, unknown> = () => ({}),
  ) => {
    const { SECTION_REGISTRY } = await import("#api/_lib/growth/sections.js");
    return stepSectionIds(step, ctx).map((id) => {
      const def = SECTION_REGISTRY.find((d) => d.id === id);
      return {
        id,
        status: "ok",
        evidence_ids: ["a1"],
        body: bodyOf(def?.format ?? "prose"),
        ...over(id),
      };
    });
  };
  const capture = (text: string) => {
    const seen: string[] = [];
    const callModel = vi.fn(async (bundle: { user: string }) => {
      seen.push(bundle.user);
      return reply(text);
    });
    return { seen, callModel };
  };

  it("1단계는 별칭으로 답한 신호를 활동 id 로 저장한다", async () => {
    const { seen, callModel } = capture(
      JSON.stringify({
        signals: [
          {
            activityId: "a2",
            axes: ["B"],
            method: "실험",
            keywords: ["열"],
            summary: "요약",
          },
        ],
      }),
    );
    const r = await runStep(1, ctx, emptyStored(), deps({ callModel }));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(seen[0]).not.toMatch(uuidPattern);
    const by = (
      r.patch.signals as {
        byActivity: { activityId: string; axes: string[] }[];
      }
    ).byActivity;
    expect(by.map((s) => s.activityId)).toEqual(U);
    expect(by[1]?.axes).toEqual(["B"]);
  });

  it("3단계는 별칭 근거를 활동 id 로 저장한다", async () => {
    const { seen, callModel } = capture(
      narrativeJson([
        sec8({
          evidence_ids: ["a2"],
          body: [{ text: "a1 반복", evidence_ids: ["a1"] }],
        }),
      ]),
    );
    const r = await runStep(3, ctx, withSigs(), deps({ callModel }));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(seen[0]).not.toMatch(uuidPattern);
    const s = (r.patch.sections as SectionItem[]).find((x) => x.id === "1-8");
    expect(s?.evidence_ids).toEqual([U[1]]);
  });

  it("4단계는 별칭 match 를 활동 id 로 저장한다", async () => {
    const sections = stepSectionIds(4, ctx).map((id) => ({
      id,
      status: "no_data",
      evidence_ids: [],
    }));
    const { seen, callModel } = perCall(sections, {
      match: {
        aligned: [{ text: "일치", evidenceIds: ["a3"] }],
        conflicting: [],
      },
    });
    const r = await runStep(4, ctx, withSigs(), deps({ callModel }));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(seen[0]).not.toMatch(uuidPattern);
    expect(r.output.match?.aligned[0]?.evidenceIds).toEqual([U[2]]);
  });

  it("5단계는 모델이 1-9 만 보내도 통과하고 앱 1-10 의 근거는 활동 id 다", async () => {
    const { seen, callModel } = capture(
      JSON.stringify({
        sections: [
          {
            id: "1-9",
            status: "ok",
            body: {
              rows: [{ label: "고1-1", value: "연계", evidence_ids: [] }],
            },
            evidence_ids: [],
          },
        ],
      }),
    );
    const r = await runStep(5, ctx, withSigs(), deps({ callModel }));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(seen[0]).not.toMatch(uuidPattern);
    const item = (r.patch.sections as SectionItem[]).find(
      (x) => x.id === "1-10",
    );
    expect(item?.evidence_ids).toEqual(U);
  });

  it("6단계는 별칭 근거로 통과한다", async () => {
    const { computeStep6 } = await import("#api/_lib/growth/report/compute.js");
    const axes = computeStep6(ctx, sigs as never);
    const label = (a: string) => axes.find((x) => x.axis === a)?.verdictLabel;
    const axisRows = (id: string) => {
      const a = { "2-1": "A", "2-2": "B", "2-3": "C", "2-4": "D", "2-5": "E" }[
        id
      ];
      return a ? { body: { rows: [{ label: "판정", value: label(a) }] } } : {};
    };
    const sections = await sectionsFor(6, (id) => ({
      evidence_ids: id === "2-3" ? ["a3"] : ["a1"],
      ...axisRows(id),
    }));
    const { seen, callModel } = perCall(sections);
    const r = await runStep(
      6,
      ctx,
      withSigs({
        signals: {
          byActivity: sigs,
          match: { aligned: [], conflicting: [] },
        },
      }),
      deps({ callModel }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(seen[0]).not.toMatch(uuidPattern);
    const out = r.output.sections ?? [];
    expect(out.find((x) => x.id === "2-1")?.evidence_ids.sort()).toEqual(
      axes.find((x) => x.axis === "A")?.activityIds.sort(),
    );
  });

  it("7단계는 설문 대조의 활동 id 를 별칭으로 싣고 별칭 근거로 통과한다", async () => {
    const { computeStep5, computeStep6 } = await import(
      "#api/_lib/growth/report/compute.js"
    );
    const { consistency } = computeStep5(ctx, sigs as never);
    const axes = computeStep6(ctx, sigs as never);
    const stored = withSigs({
      signals: {
        byActivity: sigs,
        match: {
          aligned: [{ text: "일치", evidenceIds: [U[1]] }],
          conflicting: [],
        },
      },
      narrative_theme: "열과 에너지 흐름",
      grade_subthemes: [{ grade: "고1", stage: "seed", text: "기초" }],
      consistency,
      axis_scores: axes,
    });
    const sections = await sectionsFor(7);
    const plan = [
      {
        program: "deep",
        title: "탐구 방향 정하기",
        description: "방향과 조건만 정한다",
        priority: "required",
        axis: "C",
        category: null,
        period: "semester",
        periodLabel: "2학기",
        deadline: null,
      },
    ];
    const { seen, callModel } = capture(
      JSON.stringify({ sections, planDraft: plan }),
    );
    const r = await runStep(7, ctx, stored, deps({ callModel }));
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(seen[0]).not.toMatch(uuidPattern);
    expect(seen[0]).toMatch(/"evidenceIds": \[\s*"a2"\s*\]/);
    expect(r.output.sections?.[0]?.evidence_ids).toEqual([U[0]]);
  });

  it("모르는 별칭만 쓰면 3단계는 unknown_evidence 로 두 번 실패한다", async () => {
    const { callModel } = capture(
      narrativeJson([
        sec8({
          evidence_ids: ["a99"],
          body: [{ text: "x", evidence_ids: ["a99"] }],
        }),
      ]),
    );
    const r = await runStep(3, ctx, withSigs(), deps({ callModel }));
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.issues.map((i) => i.code)).toContain("unknown_evidence");
  });
});

describe("1단계 묶음 호출", () => {
  const many = (n: number) => {
    const activities = Array.from({ length: n }, (_, i) =>
      activity(`act-${String(i + 1).padStart(3, "0")}`),
    );
    return makeContext({
      activities,
      evidenceIds: activities.map((a) => a.id),
    });
  };
  /** 프롬프트에 실린 활동 별칭을 읽어 그 활동들의 신호로 답한다. */
  const aliasesIn = (user: string): string[] =>
    [...user.matchAll(/"id": "(a\d+)"/g)].map((m) => m[1] ?? "");
  const answer = (user: string): ModelReply =>
    reply(
      JSON.stringify({
        signals: aliasesIn(user).map((alias) => ({
          activityId: alias,
          axes: ["A"],
          method: "실험",
          keywords: ["열"],
          summary: `요약 ${alias}`,
        })),
      }),
    );
  const byActivityOf = (r: Awaited<ReturnType<typeof runStep>>) => {
    if (!r.ok) throw new Error(JSON.stringify(r));
    return (r.patch.signals as { byActivity: { activityId: string }[] })
      .byActivity;
  };

  it.each([
    [16, [15, 1]],
    [37, [15, 15, 7]],
    [60, [15, 15, 15, 15]],
  ])(
    "활동 %i건은 묶음 %j 로 나눠 부르고 별칭은 전체 기준이며 순서대로 합친다",
    async (n, sizes) => {
      const ctx = many(n);
      const seen: string[] = [];
      const callModel = vi.fn(async (bundle: { user: string }) => {
        seen.push(bundle.user);
        return answer(bundle.user);
      });
      const r = await runStep(1, ctx, emptyStored(), deps({ callModel }));
      expect(callModel).toHaveBeenCalledTimes(sizes.length);
      let start = 0;
      for (const size of sizes) {
        const prompt = seen.find((u) => u.includes(`"a${start + 1}"`));
        if (!prompt) throw new Error(`a${start + 1} 묶음 없음`);
        expect(aliasesIn(prompt)).toEqual(
          Array.from({ length: size }, (_, i) => `a${start + i + 1}`),
        );
        start += size;
      }
      const by = byActivityOf(r);
      expect(by.map((s) => s.activityId)).toEqual(
        ctx.activities.map((a) => a.id),
      );
      if (r.ok) expect(r.extraAttempts).toBe(0);
    },
  );

  it("번들 callInfo 에 묶음 번호(0부터)와 시도 번호를 싣는다", async () => {
    let truncatedOnce = false;
    const infos: unknown[] = [];
    const callModel = vi.fn(async (b: { user: string; callInfo?: unknown }) => {
      infos.push(b.callInfo);
      if (!truncatedOnce && b.user.includes('"a16"')) {
        truncatedOnce = true;
        return reply('{"signals":[', "MAX_TOKENS");
      }
      return answer(b.user);
    });
    await runStep(1, many(37), emptyStored(), deps({ callModel }));
    const batch = (batchIndex: number, attempt: number) => ({
      step: 1,
      kind: "batch",
      sectionId: null,
      batchIndex,
      attempt,
    });
    expect(infos).toHaveLength(4);
    expect(infos).toContainEqual(batch(0, 0));
    expect(infos).toContainEqual(batch(1, 0));
    expect(infos).toContainEqual(batch(1, 1));
    expect(infos).toContainEqual(batch(2, 0));
  });

  it("활동 15건 이하는 호출 1회다", async () => {
    const callModel = vi.fn(async (b: { user: string }) => answer(b.user));
    const r = await runStep(1, many(15), emptyStored(), deps({ callModel }));
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(byActivityOf(r)).toHaveLength(15);
  });

  it("활동 100건(7묶음)에서도 동시에 진행 중인 호출은 6을 넘지 않는다", async () => {
    let running = 0;
    let peak = 0;
    const callModel = vi.fn(async (b: { user: string }) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return answer(b.user);
    });
    const r = await runStep(1, many(100), emptyStored(), deps({ callModel }));
    expect(callModel).toHaveBeenCalledTimes(7);
    expect(peak).toBe(6);
    expect(byActivityOf(r)).toHaveLength(100);
  });

  it("한 묶음의 첫 응답이 잘리면 재요청해 성공하고 extraAttempts 는 1이다", async () => {
    let truncatedOnce = false;
    const callModel = vi.fn(async (b: { user: string }) => {
      if (!truncatedOnce && b.user.includes('"a16"')) {
        truncatedOnce = true;
        return reply('{"signals":[', "MAX_TOKENS");
      }
      return answer(b.user);
    });
    const r = await runStep(1, many(37), emptyStored(), deps({ callModel }));
    expect(byActivityOf(r)).toHaveLength(37);
    expect(callModel).toHaveBeenCalledTimes(4);
    if (r.ok) expect(r.extraAttempts).toBe(1);
  });

  it("한 묶음이 두 번 다 실패하면 단계가 실패하고 patch 도 없다", async () => {
    const callModel = vi.fn(async (b: { user: string }) =>
      b.user.includes('"a16"')
        ? reply('{"signals":[', "MAX_TOKENS")
        : answer(b.user),
    );
    const r = await runStep(1, many(37), emptyStored(), deps({ callModel }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failure).toBe("validation");
    expect(r.extraAttempts).toBe(1);
    expect(r.issues.map((i) => i.code)).toEqual(["truncated"]);
    expect("patch" in r).toBe(false);
  });

  it("upstream 오류 묶음이 섞이면 failure 는 upstream 이다", async () => {
    const callModel = vi.fn(async (b: { user: string }) => {
      if (b.user.includes('"a1"')) throw new Error("boom");
      if (b.user.includes('"a16"')) return reply('{"signals":[', "MAX_TOKENS");
      return answer(b.user);
    });
    const r = await runStep(1, many(37), emptyStored(), deps({ callModel }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure).toBe("upstream");
  });

  it("단계 예산이 끝나면 timeout 이다", async () => {
    const callModel = vi.fn(async (b: { user: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return answer(b.user);
    });
    const r = await runStep(
      1,
      many(100),
      emptyStored(),
      deps({
        callModel,
        budgetMs: 20,
        now: () => new Date().toISOString(),
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure).toBe("timeout");
    // 예산이 끝난 뒤에는 남은 묶음을 띄우지 않는다.
    expect(callModel.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("시계가 멈춰 있어도 묶음 하나가 시간 초과되면 남은 묶음을 띄우지 않는다", async () => {
    const callModel = vi.fn(async (b: { user: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return answer(b.user);
    });
    const r = await runStep(
      1,
      many(100),
      emptyStored(),
      deps({
        callModel,
        budgetMs: 20,
        now: () => "2026-01-01T00:00:00.000Z",
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure).toBe("timeout");
    expect(callModel.mock.calls.length).toBeLessThanOrEqual(6);
  });
});

describe("병렬 호출 계기판 기록", () => {
  type Options = {
    maxOutputTokens: number;
    abortSignal: AbortSignal;
    telemetry?: AiTrace;
  };
  type Responder = (
    user: string,
    retry: boolean,
  ) => { text: string; finishReason: string; delayMs: number };

  /** 호출마다 지연을 다르게 주고, 받은 자식 핸들에 응답 값으로 행을 직접 기록하는 가짜 callStructured. */
  const fakeCallStructured =
    (respond: Responder) =>
    async (_system: string, user: string, options: Options) => {
      const retry = user.includes("이전 응답의 문제");
      const r = respond(user, retry);
      await new Promise((resolve) => setTimeout(resolve, r.delayMs));
      options.telemetry?.recordCall({
        kind: "generate",
        model: "gemini-fake",
        startedAt: 1_700_000_000_000,
        latencyMs: r.delayMs,
        transportAttempt: 1,
        status: "ok",
        finishReason: r.finishReason,
        usage: {
          outputTokens:
            r.finishReason === "MAX_TOKENS" ? options.maxOutputTokens : 100,
        },
      });
      return { text: r.text, finishReason: r.finishReason };
    };

  const runBoth = async (
    step: 1 | 4,
    ctx: ReportContext,
    stored: StoredOutputs,
    respond: Responder,
  ) => {
    const trace = createAiTrace({
      service: "growth",
      feature: "report_step",
      step: String(step),
    });
    const withTrace = await runStep(
      step,
      ctx,
      stored,
      deps({
        callModel: callModelWith(fakeCallStructured(respond) as never, trace),
      }),
    );
    const without = await runStep(
      step,
      ctx,
      stored,
      deps({ callModel: callModelWith(fakeCallStructured(respond) as never) }),
    );
    return { trace, withTrace, without };
  };

  const rowsOf = (trace: AiTrace) =>
    [...trace.calls]
      .map((r) => ({
        step: r.step,
        callKey: r.call_key,
        attempt: r.attempt,
        retryReason: r.retry_reason,
        finishReason: r.finish_reason,
        outputTokens: r.output_tokens,
        validation: r.validation,
        issueCodes: r.issue_codes,
      }))
      .sort((a, b) =>
        `${a.callKey}:${a.attempt}`.localeCompare(`${b.callKey}:${b.attempt}`),
      );

  it("1단계 활동 30건(묶음 2개)은 호출마다 행 하나와 그 호출의 결과를 남긴다", async () => {
    const activities = Array.from({ length: 30 }, (_, i) =>
      activity(`act-${String(i + 1).padStart(3, "0")}`),
    );
    const ctx = makeContext({
      activities,
      evidenceIds: activities.map((a) => a.id),
    });
    const respond: Responder = (user, retry) => {
      const aliases = [...user.matchAll(/"id": "(a\d+)"/g)].map(
        (m) => m[1] ?? "",
      );
      const second = aliases.includes("a16");
      if (second && !retry)
        return { text: '{"signals":[', finishReason: "MAX_TOKENS", delayMs: 1 };
      return {
        text: JSON.stringify({
          signals: aliases.map((alias) => ({
            activityId: alias,
            axes: ["A"],
            method: "실험",
            keywords: ["열"],
            summary: `요약 ${alias}`,
          })),
        }),
        finishReason: "STOP",
        // 첫 묶음을 가장 늦게 끝내 완료 순서를 섞는다.
        delayMs: second ? 2 : 15,
      };
    };
    const { trace, withTrace, without } = await runBoth(
      1,
      ctx,
      emptyStored(),
      respond,
    );
    expect(withTrace.ok).toBe(true);
    expect(withTrace).toEqual(without);
    const maxTokens = buildStepPrompt(1, {
      context: ctx,
      prior: {},
      batch: activities.slice(15),
      batchIndex: 1,
    }).maxOutputTokens;
    expect(rowsOf(trace)).toEqual([
      {
        step: "1",
        callKey: "batch:0",
        attempt: 1,
        retryReason: null,
        finishReason: "STOP",
        outputTokens: 100,
        validation: "ok",
        issueCodes: null,
      },
      {
        step: "1",
        callKey: "batch:1",
        attempt: 1,
        retryReason: null,
        finishReason: "MAX_TOKENS",
        outputTokens: maxTokens,
        validation: "failed",
        issueCodes: ["truncated"],
      },
      {
        step: "1",
        callKey: "batch:1",
        attempt: 2,
        retryReason: "truncated",
        finishReason: "STOP",
        outputTokens: 100,
        validation: "ok",
        issueCodes: null,
      },
    ]);
  });

  it("4단계 섹션과 match 호출은 각자 call_key 행에 자기 검증 결과를 남긴다", async () => {
    const ctx = makeContext();
    const stored = emptyStored({
      signals: {
        byActivity: ctx.activities.map((a) => ({
          activityId: a.id,
          axes: ["A"],
          linkage: [],
          keywords: [],
          method: null,
          summary: "s",
        })),
      },
      narrative_theme: "열 흐름",
      grade_subthemes: [{ grade: "고1", stage: "seed", text: "기초" }],
    });
    const ids = stepSectionIds(4, ctx);
    expect(ids.length).toBeGreaterThan(1);
    const [badId, cutId] = ids;
    const respond: Responder = (user, retry) => {
      const id = /작성할 항목[^\n]*\n\[\s*\{\s*"id": "([\d-]+)"/.exec(
        user,
      )?.[1];
      if (!id)
        return {
          text: JSON.stringify({
            match: {
              aligned: [{ text: "일치", evidenceIds: ["a1"] }],
              conflicting: [],
            },
          }),
          finishReason: "STOP",
          delayMs: 1,
        };
      if (id === badId && !retry)
        return { text: "not json", finishReason: "STOP", delayMs: 12 };
      if (id === cutId && !retry)
        return { text: "{", finishReason: "MAX_TOKENS", delayMs: 3 };
      return {
        text: JSON.stringify({
          sections: [{ id, status: "no_data", evidence_ids: [] }],
        }),
        finishReason: "STOP",
        delayMs: 20 - ids.indexOf(id) * 2,
      };
    };
    const { trace, withTrace, without } = await runBoth(
      4,
      ctx,
      stored,
      respond,
    );
    if (!withTrace.ok) throw new Error(JSON.stringify(withTrace.issues));
    expect(withTrace).toEqual(without);

    const rows = rowsOf(trace);
    expect(rows).toHaveLength(ids.length + 1 + 2);
    expect(rows.every((r) => r.step === "4")).toBe(true);
    const keyed = (key: string, attempt: number) =>
      rows.find((r) => r.callKey === key && r.attempt === attempt);
    expect(keyed("match", 1)).toMatchObject({
      validation: "ok",
      retryReason: null,
    });
    expect(keyed(`section:${badId}`, 1)).toMatchObject({
      validation: "failed",
      issueCodes: ["invalid_json"],
      finishReason: "STOP",
    });
    expect(keyed(`section:${badId}`, 2)).toMatchObject({
      validation: "ok",
      retryReason: "invalid_json",
    });
    const cutMax = buildStepPrompt(4, {
      context: ctx,
      prior: {
        signals: [],
        narrative: {
          theme: "열 흐름",
          subthemes: [{ grade: "고1", stage: "seed", text: "기초" }],
        },
      },
      call: { kind: "section", id: cutId ?? "" },
    }).maxOutputTokens;
    expect(keyed(`section:${cutId}`, 1)).toMatchObject({
      validation: "failed",
      issueCodes: ["truncated"],
      finishReason: "MAX_TOKENS",
      outputTokens: cutMax,
    });
    expect(keyed(`section:${cutId}`, 2)).toMatchObject({
      validation: "ok",
      retryReason: "truncated",
      finishReason: "STOP",
      outputTokens: 100,
    });
    for (const id of ids.slice(2))
      expect(keyed(`section:${id}`, 1)).toMatchObject({
        validation: "ok",
        issueCodes: null,
      });
  });
});
