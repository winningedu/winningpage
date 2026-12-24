import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  claimStep: vi.fn(),
  finishStep: vi.fn(),
  terminateSession: vi.fn(),
  reverseCredit: vi.fn(),
  consumeCredit: vi.fn(),
  loadSessionActivities: vi.fn(),
  loadReports: vi.fn(),
  loadEvidenceRows: vi.fn(),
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
import { SCORE_RUBRIC } from "#api/_lib/selfeval/dictionaries.js";
import {
  buildVerifyInput,
  buildVerifySpec,
  runVerify,
} from "#api/_lib/selfeval/steps/verify.js";
import type {
  ActivityRecordLike,
  Analysis,
  GenerationSections,
  ReportRow,
  SessionRow,
  SupportLinkState,
  VerificationSections,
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
    sources: [],
    createdAt: "2026-01-01T00:00:00Z",
    ...p,
  }) as ActivityRecordLike;

const session = (p: Partial<SessionRow> = {}) =>
  ({
    id: "s1",
    area: "subject",
    grade_label: "고2",
    subject: "물리",
    activity_name: null,
    school_prompt: "탐구 과정에서 배운 점을 서술하시오",
    teacher_note: null,
    target_chars: null,
    target_chars_mode: "with_space",
    career: { career: null, department: null, universities: ["가나대"] },
    growth_applied: false,
    growth_snapshot: null,
    current_step: 4,
    regenerate_count: 0,
    ledger_id: null,
    ledger_reversed_at: null,
    ...p,
  }) as SessionRow;

const analysis = (): Analysis => ({
  values: Object.fromEntries(
    ANALYSIS_FIELDS.map((f) => [
      f,
      f === "concept" ? "농도 단위 이해" : f === "role" ? "측정 담당" : "",
    ]),
  ) as Analysis["values"],
  sources: Object.fromEntries(
    ANALYSIS_FIELDS.map((f) => [f, "record"]),
  ) as Analysis["sources"],
  conflicts: [],
});

const sections: GenerationSections = {
  paragraphs: [
    {
      role: "process",
      sentences: [
        {
          id: "p1-s1",
          text: "센서로 미세먼지를 측정하였다.",
          evidence: [
            { sourceType: "P", refId: "c1", item: "method", weight: "main" },
          ],
          feeling: false,
          confirmed: false,
        },
        {
          id: "p1-s2",
          text: "농도를 비교하였다.",
          evidence: [],
          feeling: true,
          confirmed: false,
        },
      ],
    },
  ],
};

const verificationSections: VerificationSections = {
  items: [],
  total: 80,
  format: [],
  mandatoryFixes: [],
  submittable: true,
  improvements: [],
  excluded: [],
  growthFit: null,
  charCount: { withSpace: 10, withoutSpace: 8 },
  sentenceCount: 1,
  clicheDensity: 0,
  clicheHits: [],
  numberCount: 0,
};

const reportRow = (p: Partial<ReportRow>): ReportRow => ({
  id: "g1",
  session_id: "s1",
  report_type: "generation",
  revision: 1,
  sections: p.report_type === "verification" ? verificationSections : sections,
  char_count: { withSpace: 10, withoutSpace: 8 },
  score: null,
  mandatory_fixes: null,
  created_at: "2026-10-06T00:00:00Z",
  ...p,
});

const core = () => ({ record: record("c1"), analysis: analysis() });

const verifyJson = (pass = true, linkChecks: unknown[] = []) =>
  JSON.stringify({
    linkChecks,
    items: SCORE_RUBRIC.map((r) => ({
      key: r.key,
      checks: r.checks.map((text) => ({ text, pass })),
    })),
    stageChecks: [
      { text: "a", pass },
      { text: "b", pass },
    ],
  });

const activities = (): SessionActivityWithRecord[] => [
  {
    activity_record_id: "c1",
    role: "core",
    fit_score: null,
    fit_reasons: null,
    analysis: analysis(),
    analysis_source: "model",
    record: record("c1"),
  },
  {
    activity_record_id: "s2",
    role: "support",
    fit_score: null,
    fit_reasons: null,
    analysis: null,
    analysis_source: null,
    record: record("s2", { topic: "황사 비교" }),
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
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
  mocks.reverseCredit.mockResolvedValue({ status: "reversed", reversed: true });
  mocks.terminateSession.mockResolvedValue({
    ok: true,
    needsReverse: true,
    ledgerId: "l1",
  });
  callStructured.mockResolvedValue({
    text: verifyJson(),
    finishReason: "STOP",
  });
});

describe("buildVerifyInput", () => {
  it("본문, 문장 목록, 핵심 낱말, 보조 활동 이름을 모은다", () => {
    const input = buildVerifyInput(session(), sections, core(), [
      record("s2", { topic: "황사 비교" }),
    ]);
    expect(input.text).toBe("센서로 미세먼지를 측정하였다. 농도를 비교하였다.");
    expect(input.sentences).toEqual([
      { id: "p1-s1", text: "센서로 미세먼지를 측정하였다." },
      { id: "p1-s2", text: "농도를 비교하였다." },
    ]);
    expect(input.coreTerms.concepts).toContain("단위");
    expect(input.coreTerms.roles).toContain("측정");
    expect(input.supportNames).toEqual(["황사 비교"]);
    expect(input.promptKeywords.length).toBeGreaterThan(0);
    expect(input.growth).toBeNull();
  });

  it("핵심 낱말은 핵심 분석만이 아니라 모든 선택 기록의 7항목에서 뽑는다(명세 No.55)", () => {
    const input = buildVerifyInput(session(), sections, core(), [
      record("s2", {
        concept: "공급 곡선",
        sources: ["통계청 가계동향조사"],
      }),
      record("s3", { concept: "비용 구조", sources: ["교과서 표"] }),
    ]);
    expect(input.coreTerms.concepts).toEqual(
      expect.arrayContaining(["단위", "공급", "곡선", "비용", "구조"]),
    );
    expect(input.coreTerms.sources).toEqual(
      expect.arrayContaining(["통계청 가계동향조사", "교과서 표"]),
    );
    expect(input.coreTerms.roles).toContain("측정");
    expect(new Set(input.coreTerms.concepts).size).toBe(
      input.coreTerms.concepts.length,
    );
  });

  it("성장설계가 켜져 있으면 현재 단계와 이번 학년 하위 주제를 싣는다", () => {
    const snapshot = {
      narrativeTheme: "주제",
      stage: "flower",
      gradeSubthemes: [
        { grade: "고2", stage: "flower", text: "데이터로 말하기" },
      ],
      weakAxes: [],
    } as never;
    const input = buildVerifyInput(
      session({ growth_applied: true, growth_snapshot: snapshot }),
      sections,
      core(),
      [],
    );
    expect(input.growth).toEqual({
      stageLabel: "개화",
      currentSubtheme: "데이터로 말하기",
    });
  });
});

describe("학교 문항 없는 세션", () => {
  it("buildVerifyInput 은 던지지 않고 schoolPrompt 와 낱말을 비운다", () => {
    const input = buildVerifyInput(
      session({ school_prompt: null }),
      sections,
      core(),
      [],
    );
    expect(input.schoolPrompt).toBeNull();
    expect(input.promptKeywords).toEqual([]);
  });

  it("문항 대응을 채점에서 빼고 100점으로 환산하며 promptMissing 을 싣는다", () => {
    const spec = buildVerifySpec(
      session({ school_prompt: null }),
      sections,
      core(),
      [],
    );
    const body = JSON.parse(verifyJson(true));
    body.items = body.items.filter((i: { key: string }) => i.key !== "prompt");
    const v = spec.validate(body);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const ver = v.result.sections;
    expect(ver.promptMissing).toBe(true);
    expect(ver.items.find((i) => i.key === "prompt")).toMatchObject({
      applied: false,
      score: 0,
      checks: [],
    });
    expect(ver.total).toBe(100);
    expect(ver.improvements.map((i) => i.key)).not.toContain("prompt");
  });

  it("모델이 문항 대응 확인을 false 로 보내도 점수에 넣지 않는다", () => {
    const spec = buildVerifySpec(
      session({ school_prompt: null }),
      sections,
      core(),
      [],
    );
    const v = spec.validate(JSON.parse(verifyJson(false)));
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(
        v.result.sections.items.find((i) => i.key === "prompt"),
      ).toMatchObject({ applied: false, score: 0 });
    }
  });
});

describe("buildVerifySpec", () => {
  it("검증을 통과하면 5단계로 올리고 점수와 필수 수정을 리포트에 싣는다", () => {
    const spec = buildVerifySpec(session(), sections, core(), []);
    const v = spec.validate(JSON.parse(verifyJson(true)));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const { sections: ver } = v.result;
    expect(ver.total).toBe(ver.items.reduce((sum, i) => sum + i.score, 0));
    expect(ver.total).toBeGreaterThan(0);
    expect(v.patch).toMatchObject({
      current_step: 5,
      report: {
        report_type: "verification",
        sections: ver,
        char_count: ver.charCount,
        score: ver.total,
        mandatory_fixes: ver.mandatoryFixes,
      },
    });
    expect(ver.growthFit).toBeNull();
  });

  it("문항 핵심 낱말이 본문에 있으면 모델이 false 로 줘도 서버가 통과로 덮는다", () => {
    const spec = buildVerifySpec(
      session({ school_prompt: "미세먼지 측정 과정을 서술하시오" }),
      sections,
      core(),
      [],
    );
    const v = spec.validate(JSON.parse(verifyJson(false)));
    expect(
      v.ok &&
        v.result.sections.items.find((i) => i.key === "prompt")?.checks[1]
          ?.pass,
    ).toBe(true);
  });

  it("성장설계 적용이면 단계 확인과 축 확인을 growthFit 으로 싣는다", () => {
    const snapshot = {
      narrativeTheme: "주제",
      stage: "flower",
      gradeSubthemes: [],
      weakAxes: [
        {
          axis: "x",
          name: "축",
          count: 1,
          required: 3,
          guideline: "센서 활용 늘리기",
        },
      ],
    } as never;
    const spec = buildVerifySpec(
      session({ growth_applied: true, growth_snapshot: snapshot }),
      sections,
      core(),
      [],
    );
    const v = spec.validate(JSON.parse(verifyJson(true)));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.result.sections.growthFit?.stageChecks).toHaveLength(2);
    expect(v.result.sections.growthFit?.axisChecks[0]).toMatchObject({
      name: "축",
      satisfied: true,
    });
  });

  it("확인 문장 수가 틀리면 실패 사유를 낸다", () => {
    const spec = buildVerifySpec(session(), sections, core(), []);
    expect(spec.validate({ items: [] }).ok).toBe(false);
  });
});

describe("연계 경고(명세 No.182, 190)", () => {
  const state = (over: Partial<SupportLinkState> = {}): SupportLinkState => ({
    id: "s2",
    mode: "link",
    reason: "linked",
    hop: 1,
    typeLabel: "이어받음",
    strength: "explicit",
    confirmed: false,
    quotes: [],
    carried: ["황사"],
    ...over,
  });
  const citing = (text: string): GenerationSections => ({
    paragraphs: [
      {
        sentences: [
          ...(sections.paragraphs[0]?.sentences ?? []),
          {
            id: "p1-s3",
            text,
            evidence: [
              { sourceType: "P", refId: "s2", item: "method", weight: "sub" },
            ],
            feeling: false,
            confirmed: false,
          },
        ],
      },
    ],
  });
  const supports = [record("s2", { topic: "황사 비교" })];
  const judged = [{ recordId: "s2", linkShown: true, standsWithout: true }];

  it("연계 문장을 써야 하는 기록은 코드와 모델 판정을 linkChecks 에 싣는다", () => {
    const spec = buildVerifySpec(
      session(),
      citing("황사 자료를 이어받아 농도를 비교함."),
      core(),
      supports,
      [state()],
    );
    const v = spec.validate(JSON.parse(verifyJson(true, judged)));
    expect(v.ok && v.result.sections.linkChecks).toEqual([
      {
        recordId: "s2",
        label: "황사 비교",
        status: "checked",
        linkShown: true,
        concreteWordPresent: true,
        listingSuspect: true,
      },
    ]);
  });

  it("본문이 인용하지 않은 선택 기록은 미사용이고 모델 판정을 요구하지 않는다", () => {
    const spec = buildVerifySpec(session(), sections, core(), supports, [
      state(),
    ]);
    const v = spec.validate(JSON.parse(verifyJson(true)));
    expect(v.ok && v.result.sections.linkChecks).toEqual([
      {
        recordId: "s2",
        label: "황사 비교",
        status: "unused",
        linkShown: null,
        concreteWordPresent: null,
        listingSuspect: null,
      },
    ]);
  });

  it("연계 경고는 점수, 필수 수정, 제출 가능 판정을 바꾸지 않는다", () => {
    const text = citing("황사 자료를 이어받아 농도를 비교함.");
    const plain = buildVerifySpec(session(), text, core(), supports).validate(
      JSON.parse(verifyJson(true)),
    );
    const linked = buildVerifySpec(session(), text, core(), supports, [
      state({ carried: ["없는낱말"] }),
    ]).validate(JSON.parse(verifyJson(true, judged)));
    expect(plain.ok && linked.ok).toBe(true);
    if (!plain.ok || !linked.ok) return;
    const a = plain.result.sections;
    const b = linked.result.sections;
    expect(b.linkChecks?.[0]).toMatchObject({
      concreteWordPresent: false,
      listingSuspect: true,
    });
    expect(b.total).toBe(a.total);
    expect(b.items).toEqual(a.items);
    expect(b.mandatoryFixes).toEqual(a.mandatoryFixes);
    expect(b.submittable).toBe(a.submittable);
    expect(b.format).toEqual(a.format);
    expect(b.improvements).toEqual(a.improvements);
    const report = (r: typeof plain) =>
      (r.patch as { report: { score: unknown; mandatory_fixes: unknown } })
        .report;
    expect(report(linked).score).toBe(report(plain).score);
    expect(report(linked).mandatory_fixes).toEqual(
      report(plain).mandatory_fixes,
    );
  });

  it("인용된 연계 기록의 판정이 응답에 없으면 재요청 사유다", () => {
    const spec = buildVerifySpec(
      session(),
      citing("황사 자료를 이어받아 농도를 비교함."),
      core(),
      supports,
      [state()],
    );
    const v = spec.validate(JSON.parse(verifyJson(true)));
    expect(!v.ok && v.issues.map((i) => i.code)).toEqual([
      "link_check_missing",
    ]);
  });

  it("검증 실행은 선택 기록의 연계를 읽어 점검 대상을 모델에 보낸다", async () => {
    mocks.loadEvidenceRows.mockResolvedValue({
      extras: new Map(),
      links: [
        {
          fromRecordId: "c1",
          toRecordId: "s2",
          linkType: "inherit",
          strength: "explicit",
          source: "model",
          confirmed: false,
          deleted: false,
          note: null,
          quoteFrom: null,
          quoteTo: null,
        },
      ],
      memos: [],
    });
    callStructured.mockResolvedValue({
      text: verifyJson(true, judged),
      finishReason: "STOP",
    });
    mocks.loadReports.mockResolvedValue([
      {
        id: "g1",
        session_id: "s1",
        report_type: "generation",
        revision: 1,
        sections: citing("황사 자료를 이어받아 농도를 비교함."),
        char_count: { withSpace: 10, withoutSpace: 8 },
        score: null,
        mandatory_fixes: null,
        created_at: "2026-10-06T00:00:00Z",
      },
      reportRow({
        id: "v1",
        report_type: "verification",
        revision: 1,
        score: 80,
        mandatory_fixes: [],
        created_at: "2026-10-06T00:01:00Z",
      }),
    ]);
    await runVerify(
      db,
      "u1",
      session(),
      [
        reportRow({
          sections: citing("황사 자료를 이어받아 농도를 비교함."),
        }),
      ],
      deps(),
    );
    expect(mocks.loadEvidenceRows).toHaveBeenCalledWith(db, "u1", "s1", [
      "c1",
      "s2",
    ]);
    const user = callStructured.mock.calls[0]?.[1] as string;
    expect(user).toContain("[연계 점검 대상]");
    expect(user).toContain("recordId=s2 이름=황사 비교");
  });
});

describe("runVerify", () => {
  const withGen = [reportRow({})];

  it("생성 전(단계 3)이면 order 다", async () => {
    const out = await runVerify(
      db,
      "u1",
      session({ current_step: 3 }),
      withGen,
      deps(),
    );
    expect(out).toEqual({ kind: "order", currentStep: 3 });
  });

  it("차감이 필요한데 잔여가 0 이면 선점 전에 거절한다", async () => {
    mocks.readSelfevalQuota.mockResolvedValue({ quotaRemaining: 0 });
    const out = await runVerify(db, "u1", session(), withGen, deps());
    expect(out).toEqual({ kind: "quota_exhausted" });
    expect(mocks.claimStep).not.toHaveBeenCalled();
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
      gate.then(() => [
        ...withGen,
        reportRow({
          id: "v1",
          report_type: "verification",
          revision: 1,
          score: 80,
          mandatory_fixes: [],
          created_at: "2026-10-06T00:01:00Z",
        }),
      ]),
    );

    const run = runVerify(db, "u1", session(), withGen, deps());
    await vi.waitFor(() => {
      expect(mocks.consumeCredit).toHaveBeenCalledTimes(1);
      expect(mocks.loadReports).toHaveBeenCalledTimes(1);
    });
    release();

    expect(await run).toMatchObject({ kind: "ok" });
  });

  it("성공하면 최신 검증 리포트와 차감 여부를 돌려준다", async () => {
    mocks.loadReports.mockResolvedValue([
      ...withGen,
      reportRow({
        id: "v1",
        report_type: "verification",
        revision: 1,
        score: 80,
        mandatory_fixes: [],
        created_at: "2026-10-06T00:01:00Z",
      }),
    ]);
    const out = await runVerify(db, "u1", session(), withGen, deps());
    expect(out).toMatchObject({
      kind: "ok",
      result: {
        verification: { id: "v1", revision: 1, score: 80, mandatoryFixes: [] },
        charged: true,
        currentStep: 5,
      },
    });
    expect(mocks.consumeCredit).toHaveBeenCalledWith(
      db,
      "u1",
      "s1",
      "selfeval:verify-success",
      "personal",
    );
  });

  it("활성 차감이 있으면 재차감하지 않는다", async () => {
    mocks.loadReports.mockResolvedValue([
      ...withGen,
      reportRow({
        id: "v1",
        report_type: "verification",
        created_at: "2026-10-06T00:01:00Z",
      }),
    ]);
    await runVerify(db, "u1", session({ ledger_id: "l1" }), withGen, deps());
    expect(mocks.consumeCredit).not.toHaveBeenCalled();
  });

  it("되돌려진 차감은 재검증 성공 때 다시 차감한다", async () => {
    mocks.loadReports.mockResolvedValue([
      ...withGen,
      reportRow({
        id: "v1",
        report_type: "verification",
        created_at: "2026-10-06T00:01:00Z",
      }),
    ]);
    await runVerify(
      db,
      "u1",
      session({ ledger_id: "l1", ledger_reversed_at: "2026-10-06T00:00:30Z" }),
      withGen,
      deps(),
    );
    expect(mocks.consumeCredit).toHaveBeenCalledOnce();
  });

  it("검증 실패 때 활성 차감을 되돌리고 reversed true 를 알린다", async () => {
    callStructured.mockResolvedValue({ text: "{}", finishReason: "STOP" });
    const out = await runVerify(
      db,
      "u1",
      session({ ledger_id: "l1" }),
      withGen,
      deps(),
    );
    expect(out).toMatchObject({
      kind: "failure",
      failure: "validation",
      reversed: true,
      terminal: false,
    });
    expect(mocks.reverseCredit).toHaveBeenCalledWith(
      db,
      "u1",
      "s1",
      "selfeval:verify-failed",
    );
  });

  it("차감 이력이 없으면 되돌리지 않고 reversed false 다", async () => {
    callStructured.mockRejectedValue(new Error("503"));
    const out = await runVerify(db, "u1", session(), withGen, deps());
    expect(out).toMatchObject({
      kind: "failure",
      failure: "upstream",
      reversed: false,
    });
    expect(mocks.reverseCredit).not.toHaveBeenCalled();
  });

  it("상한으로 종결된 실패는 종결 쪽에서 되돌리므로 다시 부르지 않는다", async () => {
    mocks.claimStep.mockResolvedValue({ kind: "claimed", attempts: 10 });
    callStructured.mockResolvedValue({ text: "{}", finishReason: "STOP" });
    const out = await runVerify(
      db,
      "u1",
      session({ ledger_id: "l1" }),
      withGen,
      deps(),
    );
    expect(out).toMatchObject({
      kind: "failure",
      terminal: true,
      reversed: true,
    });
    expect(mocks.reverseCredit).toHaveBeenCalledTimes(1);
    expect(mocks.reverseCredit).toHaveBeenCalledWith(
      db,
      "u1",
      "s1",
      "selfeval:exhausted",
    );
  });

  it("최신 편집본이 있으면 그 본문을 검증 대상으로 쓴다", async () => {
    const editedSections: GenerationSections = {
      paragraphs: [
        {
          role: "process",
          sentences: [
            {
              id: "p1-e1",
              text: "학생이 고친 문장이다.",
              evidence: [
                {
                  sourceType: "S",
                  refId: null,
                  item: "student_input",
                  weight: "main",
                },
              ],
              feeling: false,
              confirmed: false,
            },
          ],
        },
      ],
    };
    mocks.loadReports.mockResolvedValue([
      ...withGen,
      reportRow({
        id: "v1",
        report_type: "verification",
        created_at: "2026-10-06T00:09:00Z",
      }),
    ]);
    await runVerify(
      db,
      "u1",
      session({ ledger_id: "l1" }),
      [
        ...withGen,
        reportRow({
          id: "e1",
          report_type: "edited",
          sections: editedSections,
          created_at: "2026-10-06T00:05:00Z",
        }),
      ],
      deps(),
    );
    expect(callStructured.mock.calls[0]?.[1]).toContain(
      "학생이 고친 문장이다.",
    );
  });
});

const run = (usage: never, row: SessionRow) =>
  runVerify(usage, "u1", row, [reportRow({})], deps());
const prepare = () => {
  callStructured.mockResolvedValue({
    text: verifyJson(),
    finishReason: "STOP",
  });
  mocks.loadReports.mockResolvedValue([
    reportRow({}),
    reportRow({ id: "v1", report_type: "verification" }),
  ]);
};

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
