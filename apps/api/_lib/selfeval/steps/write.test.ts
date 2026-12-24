import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claimStep: vi.fn(),
  finishStep: vi.fn(),
  terminateSession: vi.fn(),
  reverseCredit: vi.fn(),
  consumeCredit: vi.fn(),
  loadSessionActivities: vi.fn(),
  loadEvidenceRows: vi.fn(),
  loadReports: vi.fn(),
  insertReport: vi.fn(),
  updateSession: vi.fn(),
  hasSelfevalAccess: vi.fn(),
  readSelfevalQuota: vi.fn(),
}));
vi.mock("#api/_lib/selfeval/db.js", () => ({
  claimStep: mocks.claimStep,
  finishStep: mocks.finishStep,
  terminateSession: mocks.terminateSession,
  reverseCredit: mocks.reverseCredit,
  consumeCredit: mocks.consumeCredit,
  loadSessionActivities: mocks.loadSessionActivities,
  loadReports: mocks.loadReports,
  insertReport: mocks.insertReport,
  updateSession: mocks.updateSession,
}));
vi.mock("#api/_lib/selfeval/evidenceDb.js", () => ({
  loadEvidenceRows: mocks.loadEvidenceRows,
}));
vi.mock("#api/_lib/selfeval/access.js", () => ({
  hasSelfevalAccess: mocks.hasSelfevalAccess,
  readSelfevalQuota: mocks.readSelfevalQuota,
}));

import { nonPremiumDb, usageDb } from "#api/_lib/fakeSupabase.testkit.js";
import { ANALYSIS_FIELDS } from "#api/_lib/selfeval/constants.js";
import { buildWriteEvidence } from "#api/_lib/selfeval/evidenceSources.js";
import type { LinkInfo } from "#api/_lib/selfeval/linkWrite.js";
import {
  buildWriteInput,
  buildWriteSpec,
  confirmFeelingSentence,
  repickSentenceEvidence,
  runWrite,
  saveEdit,
} from "#api/_lib/selfeval/steps/write.js";
import type {
  ActivityRecordLike,
  Analysis,
  GenerationSections,
  ReportRow,
  SessionRow,
} from "#api/_lib/selfeval/types.js";
import type { SessionActivityWithRecord } from "#api/_lib/selfeval/view.js";

const db = nonPremiumDb() as never;
const callStructured = vi.fn();
const deps = () => ({
  callStructured: callStructured as never,
  now: () => new Date().toISOString(),
  startedAt: Date.now(),
});

const record = (id: string, p: Partial<ActivityRecordLike> = {}) =>
  ({
    id,
    sourceProgram: "performance",
    status: "confirmed",
    gradeLabel: "고2",
    semester: 1,
    subjectGroup: "과학",
    subject: "물리",
    topic: "미세먼지 측정",
    concept: "농도 단위",
    method: "센서로 측정",
    result: "평균 35 마이크로그램",
    limitation: "표본이 적음",
    numbers: ["35"],
    sources: ["환경부 자료"],
    createdAt: "2026-01-01T00:00:00Z",
    ...p,
  }) as ActivityRecordLike;

const session = (p: Partial<SessionRow> = {}) =>
  ({
    id: "s1",
    area: "subject",
    subject: "물리",
    activity_name: null,
    school_prompt: "탐구 과정에서 배운 점을 서술하시오",
    teacher_note: null,
    target_chars: null,
    target_chars_mode: "with_space",
    career: { career: "의사", department: "의학과", universities: ["가나대"] },
    growth_applied: false,
    growth_snapshot: null,
    current_step: 3,
    regenerate_count: 0,
    ledger_id: null,
    ledger_reversed_at: null,
    ...p,
  }) as SessionRow;

const analysis = (p: Partial<Analysis> = {}): Analysis => ({
  values: Object.fromEntries(
    ANALYSIS_FIELDS.map((f) => [f, f === "result" ? "평균 35" : ""]),
  ) as Analysis["values"],
  sources: Object.fromEntries(
    ANALYSIS_FIELDS.map((f) => [f, f === "result" ? "record" : "empty"]),
  ) as Analysis["sources"],
  conflicts: [],
  ...p,
});

const core = (a: Analysis = analysis()) => ({
  record: record("c1"),
  analysis: a,
});

// 핵심 활동 c1 과 다른 선택 기록으로 근거 원천과 프롬프트 입력을 만든다.
const evidenceOf = (
  supports: ActivityRecordLike[] = [],
  a: Analysis = analysis(),
  links: LinkInfo[] = [],
) =>
  buildWriteEvidence(
    [
      {
        activity_record_id: "c1",
        role: "core",
        fit_score: null,
        fit_reasons: null,
        analysis: a,
        analysis_source: "model",
        record: record("c1"),
      },
      ...supports.map((s) => ({
        activity_record_id: s.id,
        role: "support" as const,
        fit_score: null,
        fit_reasons: null,
        analysis: null,
        analysis_source: null,
        record: s,
      })),
    ],
    new Map(),
    links,
    false,
    [],
  );

const sentence = (text: string) => ({
  text,
  evidence: [{ refId: "c1", item: "result", weight: "main" }],
});
const modelJson = () =>
  JSON.stringify({
    paragraphs: [
      {
        role: "process",
        sentences: [sentence("센서로 미세먼지를 측정함.")],
      },
      {
        role: "judgment",
        sentences: [sentence("평균 35 마이크로그램임.")],
      },
      { role: "wrap", sentences: [sentence("표본을 늘림.")] },
    ],
  });

const reportRow = (p: Partial<ReportRow>): ReportRow => ({
  id: "r1",
  session_id: "s1",
  report_type: "generation",
  revision: 1,
  sections: { paragraphs: [] },
  char_count: { withSpace: 10, withoutSpace: 8 },
  score: null,
  mandatory_fixes: null,
  created_at: "2026-10-06T00:00:00Z",
  ...p,
});

const activities = (a: Analysis = analysis()): SessionActivityWithRecord[] => [
  {
    activity_record_id: "c1",
    role: "core",
    fit_score: null,
    fit_reasons: null,
    analysis: a,
    analysis_source: "model",
    record: record("c1"),
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.claimStep.mockResolvedValue({ kind: "claimed", attempts: 1 });
  mocks.finishStep.mockResolvedValue(true);
  mocks.loadSessionActivities.mockResolvedValue(activities());
  mocks.loadEvidenceRows.mockResolvedValue({
    extras: new Map(),
    links: [],
    memos: [],
  });
  mocks.hasSelfevalAccess.mockResolvedValue(true);
  mocks.readSelfevalQuota.mockResolvedValue({ quotaRemaining: null });
  mocks.consumeCredit.mockResolvedValue({ status: "charged", charged: true });
  callStructured.mockResolvedValue({ text: modelJson(), finishReason: "STOP" });
});

describe("buildWriteInput", () => {
  it("미해결 충돌이 있으면 CONFLICTS_UNRESOLVED 다", () => {
    const a = analysis({
      conflicts: [
        {
          kind: "numbers",
          a: { activityId: "c1", text: "35" },
          b: { activityId: "s2", text: "80" },
          resolved: null,
        },
      ],
    });
    expect(buildWriteInput(session(), core(a), [], evidenceOf([], a))).toEqual({
      ok: false,
      code: "CONFLICTS_UNRESOLVED",
    });
  });

  it("해결된 충돌은 막지 않는다", () => {
    const a = analysis({
      conflicts: [
        {
          kind: "numbers",
          a: { activityId: "c1", text: "35" },
          b: { activityId: "s2", text: "80" },
          resolved: "35",
        },
      ],
    });
    expect(buildWriteInput(session(), core(a), [], evidenceOf([], a)).ok).toBe(
      true,
    );
  });

  it("학교 문항이 없어도 던지지 않고 문항 입력을 비운다", () => {
    const r = buildWriteInput(
      session({ school_prompt: null }),
      core(),
      [],
      evidenceOf(),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.input.schoolPrompt).toBeNull();
      expect(r.input.promptKeywords).toEqual([]);
    }
  });

  it("세션과 활동을 프롬프트 입력으로 옮긴다", () => {
    const s2 = record("s2", {
      topic: "황사 비교",
      method: "기상청 자료 분석",
      result: "황사철 증가",
    });
    const r = buildWriteInput(session(), core(), [s2], evidenceOf([s2]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.input.core).toMatchObject({
      activityName: "미세먼지 측정",
      activityId: "c1",
    });
    expect(r.input.supports).toEqual([
      {
        activityId: "s2",
        activityName: "황사 비교",
        sourceType: "P",
        summary: expect.stringContaining("방법: 기상청 자료 분석"),
        link: null,
        linkMode: "contribute",
        carried: [],
        items: ["concept", "method", "result", "limitation"],
      },
    ]);
    expect(r.input.core.sourceType).toBe("P");
    expect(r.input.memos).toEqual([]);
    expect(r.input.promptKeywords.length).toBeGreaterThan(0);
    expect(r.input.career).toEqual({ career: "의사", department: "의학과" });
    expect(r.input.growth).toBeNull();
    expect(r.input.mode).toBe("with_space");
  });

  it("성장설계가 켜져 있고 주제가 있으면 강조점을 싣는다", () => {
    const snapshot = {
      narrativeTheme: "환경 데이터 탐구자",
      stage: "flower",
      weakAxes: [
        {
          axis: "a",
          name: "축",
          count: 1,
          required: 3,
          guideline: "수치를 더 넣기",
        },
      ],
    } as never;
    const r = buildWriteInput(
      session({ growth_applied: true, growth_snapshot: snapshot }),
      core(),
      [],
      evidenceOf(),
    );
    expect(r.ok && r.input.growth).toEqual({
      theme: "환경 데이터 탐구자",
      stageLabel: "개화",
      weakAxisGuidelines: ["수치를 더 넣기"],
    });
  });
});

describe("buildWriteSpec", () => {
  it("검증을 통과하면 4단계로 올리고 생성 리포트를 patch 에 싣는다", () => {
    const built = buildWriteSpec(session(), core(), [], evidenceOf(), false);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const v = built.spec.validate(JSON.parse(modelJson()));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.patch).toMatchObject({
      current_step: 4,
      report: {
        report_type: "generation",
        score: null,
        mandatory_fixes: null,
        sections: v.result.sections,
        char_count: v.result.charCount,
      },
    });
    expect(v.patch.regenerate_increment).toBeUndefined();
  });

  it("재생성이면 patch 에 regenerate_increment 를 싣는다", () => {
    const built = buildWriteSpec(session(), core(), [], evidenceOf(), true);
    expect(built.ok && built.spec.patchOnSuccess).toEqual({
      regenerate_increment: true,
    });
  });

  it("확인하지 않은 암묵 연계 기록을 인과로 쓴 문장은 재요청 사유이고 확인 필요로 남긴다(명세 No.193)", () => {
    const s2 = record("s2");
    const evidence = evidenceOf([s2], analysis(), [
      {
        fromRecordId: "c1",
        toRecordId: "s2",
        linkType: "inherit",
        strength: "implicit",
        source: "model",
        confirmed: false,
        deleted: false,
        note: null,
        quoteFrom: null,
        quoteTo: null,
      },
    ]);
    const built = buildWriteSpec(session(), core(), [s2], evidence, false);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const body = JSON.parse(modelJson());
    body.paragraphs[0].sentences[0] = {
      text: "환경부 자료를 바탕으로 측정함.",
      evidence: [{ refId: "s2", item: "method", weight: "sub" }],
    };
    const v = built.spec.validate(body);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.softIssues?.map((i) => i.code)).toEqual([
      "causal_unconfirmed_link",
    ]);
    expect(v.result.sections.paragraphs[0]?.sentences[0]?.feeling).toBe(true);
  });

  it("보조 활동이 있어도 문단 수를 고정하지 않는다", () => {
    const s2 = record("s2");
    const built = buildWriteSpec(
      session(),
      core(),
      [s2],
      evidenceOf([s2]),
      false,
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.spec.validate(JSON.parse(modelJson())).ok).toBe(true);
  });
});

describe("runWrite", () => {
  it("분석 전(단계 2)이면 order 다", async () => {
    const out = await runWrite(
      db,
      "u1",
      session({ current_step: 2 }),
      [],
      deps(),
    );
    expect(out).toEqual({ kind: "order", currentStep: 2 });
  });

  it("충돌이 남아 있으면 모델을 부르지 않고 409 로 거절한다", async () => {
    mocks.loadSessionActivities.mockResolvedValue(
      activities(
        analysis({
          conflicts: [
            {
              kind: "numbers",
              a: { activityId: "c1", text: "35" },
              b: { activityId: "s2", text: "80" },
              resolved: null,
            },
          ],
        }),
      ),
    );
    const out = await runWrite(db, "u1", session(), [], deps());
    expect(out).toMatchObject({
      kind: "rejected",
      status: 409,
      code: "CONFLICTS_UNRESOLVED",
    });
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });

  it("진행 중 기록 근거는 버리고 확인한 수기 메모 근거는 H 로 저장한다", async () => {
    const s2 = record("s2");
    mocks.loadSessionActivities.mockResolvedValue([
      ...activities(),
      {
        activity_record_id: "s2",
        role: "support",
        fit_score: null,
        fit_reasons: null,
        analysis: null,
        analysis_source: null,
        record: s2,
      },
    ]);
    mocks.loadEvidenceRows.mockResolvedValue({
      extras: new Map([
        [
          "s2",
          {
            recordStatus: "in_progress",
            entryKind: null,
            summary: null,
            reflection: null,
          },
        ],
      ]),
      links: [],
      memos: [
        {
          id: "m1",
          writtenAt: "2026-05-03",
          text: "센서를 직접 설치함",
          confirmed: true,
          included: true,
          belongsTo: "c1",
        },
      ],
    });
    callStructured.mockResolvedValue({
      text: JSON.stringify({
        paragraphs: [
          {
            sentences: [
              {
                text: "다른 활동의 방법을 이음.",
                evidence: [{ refId: "s2", item: "method", weight: "main" }],
              },
              {
                text: "센서를 직접 설치함.",
                evidence: [{ refId: "m1", item: "action", weight: "main" }],
              },
            ],
          },
        ],
      }),
      finishReason: "STOP",
    });
    mocks.loadReports.mockResolvedValue([reportRow({})]);
    await runWrite(db, "u1", session(), [], deps());
    const sections = mocks.finishStep.mock.calls[0]?.[4].patch.report.sections;
    const [wip, memo] = sections.paragraphs[0].sentences;
    expect(wip.evidence).toEqual([]);
    expect(wip.feeling).toBe(true);
    expect(memo.evidence).toEqual([
      { sourceType: "H", refId: "m1", item: "action", weight: "main" },
    ]);
    expect(memo.feeling).toBe(false);
    expect(JSON.stringify(callStructured.mock.calls[0])).toContain(
      "센서를 직접 설치함",
    );
  });

  it("재생성 상한이면 선점 없이 regenerate_exhausted 다", async () => {
    const out = await runWrite(
      db,
      "u1",
      session({ regenerate_count: 3 }),
      [reportRow({})],
      deps(),
    );
    expect(out).toEqual({ kind: "regenerate_exhausted" });
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });

  it("첫 생성 때 regenerate_count 가 상한이어도 막지 않는다", async () => {
    mocks.loadReports.mockResolvedValue([reportRow({})]);
    const out = await runWrite(
      db,
      "u1",
      session({ regenerate_count: 3 }),
      [],
      deps(),
    );
    expect(out.kind).toBe("ok");
  });

  it("차감이 필요한데 이용권이 없으면 선점 전에 no_entitlement 다", async () => {
    mocks.hasSelfevalAccess.mockResolvedValue(false);
    const out = await runWrite(db, "u1", session(), [], deps());
    expect(out).toEqual({ kind: "no_entitlement" });
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });

  it("잔여가 0 이면 quota_exhausted 다", async () => {
    mocks.readSelfevalQuota.mockResolvedValue({ quotaRemaining: 0 });
    const out = await runWrite(db, "u1", session(), [], deps());
    expect(out).toEqual({ kind: "quota_exhausted" });
  });

  it("모델 호출 중에 판정이 달라져도 첫 판정 값이 차감까지 간다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    callStructured.mockImplementation(async () => {
      vi.stubEnv("SITE", "winning");
      return { text: modelJson(), finishReason: "STOP" };
    });
    mocks.loadReports.mockResolvedValue([reportRow({ id: "r9", revision: 1 })]);

    await runWrite(db, "u1", session(), [], deps());

    expect(mocks.consumeCredit.mock.calls.map((c) => c.slice(3))).toEqual([
      ["selfeval:reserve", "tenant"],
      ["selfeval:write-success", "tenant"],
    ]);
    vi.unstubAllEnvs();
  });

  it("성공 뒤 차감과 저장된 리포트 읽기를 함께 시작한다", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mocks.consumeCredit.mockReturnValue(
      gate.then(() => ({ status: "charged", charged: true })),
    );
    mocks.loadReports.mockReturnValue(
      gate.then(() => [reportRow({ id: "r9", revision: 1 })]),
    );

    const run = runWrite(db, "u1", session(), [], deps());
    await vi.waitFor(() => {
      expect(mocks.consumeCredit).toHaveBeenCalledTimes(1);
      expect(mocks.loadReports).toHaveBeenCalledTimes(1);
    });
    release();

    expect(await run).toMatchObject({ kind: "ok" });
  });

  it("첫 생성 성공 뒤 차감하고 저장된 리포트와 남은 재생성 횟수를 돌려준다", async () => {
    mocks.loadReports.mockResolvedValue([reportRow({ id: "r9", revision: 1 })]);
    const out = await runWrite(db, "u1", session(), [], deps());
    expect(out).toMatchObject({
      kind: "ok",
      attempts: 1,
      softIssues: [],
      result: {
        report: { id: "r9", revision: 1 },
        charged: true,
        regenerationsLeft: 3,
        currentStep: 4,
      },
    });
    expect(mocks.consumeCredit).toHaveBeenCalledWith(
      db,
      "u1",
      "s1",
      "selfeval:write-success",
      "personal",
    );
    const patch = mocks.finishStep.mock.calls[0]?.[4].patch;
    expect(patch.regenerate_increment).toBeUndefined();
  });

  it("재생성이면 횟수를 올리고 이미 차감된 세션은 다시 차감하지 않는다", async () => {
    mocks.loadReports.mockResolvedValue([
      reportRow({ id: "r1" }),
      reportRow({ id: "r2", revision: 2 }),
    ]);
    const out = await runWrite(
      db,
      "u1",
      session({ regenerate_count: 1, ledger_id: "l1", current_step: 5 }),
      [reportRow({})],
      deps(),
    );
    expect(out).toMatchObject({
      kind: "ok",
      result: {
        report: { id: "r2", revision: 2 },
        charged: true,
        regenerationsLeft: 1,
        currentStep: 5,
      },
    });
    expect(mocks.consumeCredit).not.toHaveBeenCalled();
    expect(mocks.hasSelfevalAccess).not.toHaveBeenCalled();
    expect(mocks.finishStep.mock.calls[0]?.[4].patch.regenerate_increment).toBe(
      true,
    );
  });

  it("차감이 거절돼도 진행은 막지 않고 charged false 로 알린다", async () => {
    mocks.consumeCredit.mockResolvedValue({
      status: "quota_exhausted",
      charged: false,
    });
    mocks.loadReports.mockResolvedValue([reportRow({})]);
    const out = await runWrite(db, "u1", session(), [], deps());
    expect(out.kind === "ok" && out.result.charged).toBe(false);
  });

  it("모델 실패면 차감하지 않는다", async () => {
    callStructured.mockResolvedValue({ text: "{}", finishReason: "STOP" });
    const out = await runWrite(db, "u1", session(), [], deps());
    expect(out).toMatchObject({ kind: "failure", failure: "validation" });
    expect(mocks.consumeCredit).not.toHaveBeenCalled();
  });
});

const base: GenerationSections = {
  paragraphs: [
    {
      role: "process",
      sentences: [
        {
          id: "p1-s1",
          text: "첫 문장이다.",
          evidence: [
            { sourceType: "P", refId: "c1", item: "result", weight: "main" },
          ],
          feeling: true,
          confirmed: false,
        },
      ],
    },
  ],
};

describe("saveEdit", () => {
  it("생성 전(단계 3)이면 order 다", async () => {
    const out = await saveEdit(db, "u1", session({ current_step: 3 }), base, [
      "a",
    ]);
    expect(out.kind).toBe("order");
  });

  it("문단 수가 달라도 저장하고, 문단이 하나도 없으면 400 PARAGRAPH_COUNT 다", async () => {
    mocks.insertReport.mockResolvedValue(
      reportRow({ id: "e2", report_type: "edited", revision: 2 }),
    );
    const changed = await saveEdit(
      db,
      "u1",
      session({ current_step: 4 }),
      base,
      ["a", "b"],
    );
    expect(changed.kind).toBe("done");
    mocks.insertReport.mockClear();
    const none = await saveEdit(
      db,
      "u1",
      session({ current_step: 4 }),
      base,
      [],
    );
    expect(none).toMatchObject({
      kind: "rejected",
      status: 400,
      code: "PARAGRAPH_COUNT",
    });
    expect(mocks.insertReport).not.toHaveBeenCalled();
  });

  it("고친 본문을 edited 리포트로 쌓는다", async () => {
    mocks.insertReport.mockResolvedValue(
      reportRow({ id: "e1", report_type: "edited", revision: 2 }),
    );
    const out = await saveEdit(db, "u1", session({ current_step: 4 }), base, [
      "새 문장이다.",
    ]);
    expect(out).toMatchObject({
      kind: "done",
      result: { report: { id: "e1", revision: 2 } },
    });
    const row = mocks.insertReport.mock.calls[0]?.[3];
    expect(row).toMatchObject({
      report_type: "edited",
      score: null,
      mandatory_fixes: null,
      char_count: { withSpace: 7, withoutSpace: 6 },
    });
    expect(row.sections.paragraphs[0].sentences[0].text).toBe("새 문장이다.");
    expect(mocks.updateSession).toHaveBeenCalledWith(db, "u1", "s1", {
      last_activity_at: expect.any(String),
    });
  });
});

describe("confirmFeelingSentence", () => {
  it("느낌 문장을 확인 처리한 본문을 edited 로 쌓는다", async () => {
    mocks.insertReport.mockResolvedValue(
      reportRow({ id: "e2", report_type: "edited", revision: 1 }),
    );
    const out = await confirmFeelingSentence(
      db,
      "u1",
      session({ current_step: 4 }),
      base,
      "p1-s1",
    );
    expect(out.kind).toBe("done");
    const row = mocks.insertReport.mock.calls[0]?.[3];
    expect(row.sections.paragraphs[0].sentences[0].confirmed).toBe(true);
    expect(mocks.updateSession).toHaveBeenCalledWith(db, "u1", "s1", {
      last_activity_at: expect.any(String),
    });
  });

  it("없는 문장 id 는 404 SENTENCE_NOT_FOUND 다", async () => {
    const out = await confirmFeelingSentence(
      db,
      "u1",
      session({ current_step: 4 }),
      base,
      "nope",
    );
    expect(out).toMatchObject({
      kind: "rejected",
      status: 404,
      code: "SENTENCE_NOT_FOUND",
    });
  });

  it("생성 전이면 order 다", async () => {
    const out = await confirmFeelingSentence(
      db,
      "u1",
      session(),
      base,
      "p1-s1",
    );
    expect(out.kind).toBe("order");
  });
});

describe("repickSentenceEvidence", () => {
  it("고른 근거로 문장 근거를 바꾼 본문을 edited 로 쌓는다", async () => {
    mocks.loadSessionActivities.mockResolvedValue(activities());
    mocks.insertReport.mockResolvedValue(
      reportRow({ id: "e3", report_type: "edited", revision: 2 }),
    );
    const out = await repickSentenceEvidence(
      db,
      "u1",
      session({ current_step: 4 }),
      base,
      "p1-s1",
      [{ refId: "c1", item: "result" }],
    );
    expect(out.kind).toBe("done");
    const row = mocks.insertReport.mock.calls[0]?.[3];
    expect(row.report_type).toBe("edited");
    expect(row.sections.paragraphs[0].sentences[0].evidence).toEqual([
      { sourceType: "P", refId: "c1", item: "result", weight: "main" },
    ]);
  });

  it("없는 문장 id 는 404 SENTENCE_NOT_FOUND 이고 생성 전이면 order 다", async () => {
    mocks.loadSessionActivities.mockResolvedValue(activities());
    const missing = await repickSentenceEvidence(
      db,
      "u1",
      session({ current_step: 4 }),
      base,
      "nope",
      [],
    );
    expect(missing).toMatchObject({
      kind: "rejected",
      status: 404,
      code: "SENTENCE_NOT_FOUND",
    });
    const early = await repickSentenceEvidence(
      db,
      "u1",
      session(),
      base,
      "p1-s1",
      [],
    );
    expect(early.kind).toBe("order");
  });
});

const run = (usage: never, row: SessionRow) =>
  runWrite(usage, "u1", row, [], deps());
const prepare = () =>
  mocks.loadReports.mockResolvedValue([reportRow({ id: "r9", revision: 1 })]);

// 위닝 일반, 프리미엄 기간 안, 프리미엄 기간 밖, 스쿨멘토가 각각 어디서 차감하는지.
describe("이후 단계의 차감 기준", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    {
      name: "위닝 일반 회원은 개인 이용권으로 성공 뒤에 센다",
      charged: ["personal"],
    },
    {
      name: "프리미엄 기간 안의 새 세션은 기관 한도로 센다",
      inPeriod: true,
      charged: ["tenant", "tenant"],
    },
    {
      name: "프리미엄 기간 밖에서도 기관으로 센 세션은 기관 한도를 따른다",
      counted: true,
      charged: ["tenant", "tenant"],
    },
    {
      name: "프리미엄 기간 안에서도 개인으로 차감한 세션은 다시 세지 않는다",
      inPeriod: true,
      ledgerId: "l1",
      charged: [],
    },
  ])("$name", async ({ inPeriod, counted, ledgerId = null, charged }) => {
    vi.stubEnv("SITE", "winning");
    prepare();
    const usage = usageDb({
      inPeriod,
      tables: {
        selfeval_sessions: [
          {
            id: "s1",
            profile_id: "u1",
            ledger_id: ledgerId,
            ledger_reversed_at: null,
          },
        ],
        tenant_usage_events: counted
          ? [
              {
                id: "e1",
                profile_id: "u1",
                source_kind: "selfeval_session",
                source_id: "s1",
              },
            ]
          : [],
      },
    });

    await run(usage as never, session({ ledger_id: ledgerId }));

    expect(mocks.consumeCredit.mock.calls.map((c) => c[4])).toEqual(charged);
  });

  it("스쿨멘토는 DB 를 읽지 않고 기관 한도로 센다", async () => {
    vi.stubEnv("SITE", "schoolmentor");
    prepare();
    const read = vi.fn(() => {
      throw new Error("읽으면 안 된다");
    });

    await run({ from: read, rpc: read } as never, session());

    expect(mocks.consumeCredit.mock.calls.map((c) => c[4])).toEqual([
      "tenant",
      "tenant",
    ]);
    expect(read).not.toHaveBeenCalled();
  });

  it("판정을 못 읽으면 던지고 차감도 모델 호출도 하지 않는다", async () => {
    vi.stubEnv("SITE", "winning");
    prepare();
    const failing = {
      from: usageDb().from,
      rpc: async () => ({ data: null, error: { message: "boom" } }),
    };

    await expect(run(failing as never, session())).rejects.toThrow("boom");

    expect(mocks.consumeCredit).not.toHaveBeenCalled();
    expect(mocks.claimStep).not.toHaveBeenCalled();
  });
});
