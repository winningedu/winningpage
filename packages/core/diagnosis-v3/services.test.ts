import { describe, expect, test } from "vitest";
import { MIND_CODES, P1_CODES, P2_CODES } from "#core/diagnosis-v3/codes.js";
import {
  recommendServices,
  type ServiceInput,
} from "#core/diagnosis-v3/services.js";
import type { AreaCode, TrackCode } from "#core/diagnosis-v3/types.js";

/** Every area of the track at one score, with overrides. */
const scoresOf = (
  track: TrackCode,
  base: number,
  overrides: Partial<Record<AreaCode, number>> = {},
): Partial<Record<AreaCode, number>> => {
  const scores: Partial<Record<AreaCode, number>> = {};
  for (const code of [...P1_CODES, ...P2_CODES[track], ...MIND_CODES]) {
    scores[code] = base;
  }
  return { ...scores, ...overrides };
};

const GRADE_H1 = 3; // q1 ordinal 3 = high school year 1, track H12

const input = (patch: Partial<ServiceInput> = {}): ServiceInput => ({
  grade: GRADE_H1,
  diagnosedAt: "2026-11-09",
  joinedAt: null,
  areaScores: scoresOf("H12", 90),
  q10: [],
  q12: [],
  q14: [],
  counsel: false,
  reliability: { diagnosis: "GOOD", temperament: "NORMAL" },
  excludedServices: [],
  ...patch,
});

const codes = (result: ReturnType<typeof recommendServices>) =>
  result.ranked.map((fit) => fit.code);

describe("service fit (07_서비스)", () => {
  test("계산 예시 A27: 심화탐구 77.2 rank 1, 목표관리 71.4 rank 2", () => {
    // A27: 탐구 심화 26 and one P1_LOG area at 41 give the 9 / 50 term
    const result = recommendServices(
      input({
        areaScores: scoresOf("H12", 90, { H12_DEEP: 26, P1_LOG: 41 }),
        q10: [3, 7, 13],
        q12: [5, 6, 11],
        q14: [2, 6],
      }),
    );
    expect(codes(result)).toEqual(["DEEP", "GOAL"]);
    expect(result.ranked[0]).toMatchObject({
      fit: 77.2,
      difficulty: 50,
      hope: 20,
      deficit: 7.2,
    });
    expect(result.ranked[1]).toMatchObject({
      fit: 71.4,
      difficulty: 50,
      hope: 20,
      deficit: 1.4,
    });
  });

  test("PDF p16: 목표관리 45 and 성장설계 20, both 필요성 있음 (S3)", () => {
    // PDF p2 and p7 scores, p6 q10 picks (2, 15), 15번 option 1 (GOAL and GROW)
    const result = recommendServices(
      input({
        areaScores: {
          P1_GOAL: 74,
          P1_PRIO: 41,
          P1_PLAN: 65,
          P1_EXEC: 56,
          P1_LOG: 56,
          P1_PATT: 74,
          P1_ADJ: 83,
          H12_SUBJ: 91,
          H12_PERF: 65,
          H12_DEEP: 56,
          H12_LINK: 65,
          H12_REC: 65,
          H12_STRA: 65,
          MIND_EFF: 75,
          MIND_GROW: 75,
          MIND_RECV: 65,
        },
        q10: [2, 15],
        q14: [1],
      }),
    );
    expect(codes(result)).toEqual(["GOAL", "GROW"]);
    expect(result.ranked.map((fit) => fit.fit)).toEqual([45, 20]);
    expect(result.ranked.map((fit) => fit.band)).toEqual(["S3", "S3"]);
  });

  test("tiers: 80 and above S1, 65 and above S2, below S3 (07 B31)", () => {
    // GOAL difficulty 50 (items 3 and 7), no hope, related areas at 25 give
    // a deficit of 15 each: 65 exactly. Areas at 0 give 30: 80 exactly.
    const tier = (areaScore: number) =>
      recommendServices(
        input({
          areaScores: scoresOf("H12", 90, {
            P1_PLAN: areaScore,
            P1_EXEC: areaScore,
            P1_LOG: areaScore,
            P1_ADJ: areaScore,
          }),
          q10: [3, 7],
        }),
      ).ranked[0];
    expect(tier(0)).toMatchObject({ code: "GOAL", fit: 80, band: "S1" });
    expect(tier(25)).toMatchObject({ code: "GOAL", fit: 65, band: "S2" });
    expect(tier(26)).toMatchObject({ code: "GOAL", fit: 64.4, band: "S3" });
  });

  test("tiers compare the exact fit: 64.95 shows as 65 but is 필요성 있음 (07 B31)", () => {
    // GOAL: q10 3 is 1 of 2 (25), q14 1 is hope (20), deficits 50+50+33+0
    // over 4 areas give 0.6 * 133 / 4 = 19.95
    const goal = recommendServices(
      input({
        areaScores: scoresOf("H12", 90, {
          P1_PLAN: 0,
          P1_EXEC: 0,
          P1_LOG: 17,
          P1_ADJ: 50,
        }),
        q10: [3],
        q14: [1],
      }),
    ).ranked[0];
    expect(goal).toMatchObject({ code: "GOAL", fit: 65, band: "S3" });
  });

  test("tie step 1 compares the exact fit, not the rounded one (23 r17)", () => {
    // GROW 30.4 without hope: q12 7 is 1 of 2 (25), 0.6 * 27 / 3 = 5.4.
    // GOAL 30.35 with hope: q14 2 (20), 0.6 * 69 / 4 = 10.35. Both show 30.4.
    const result = recommendServices(
      input({
        areaScores: scoresOf("H12", 90, {
          H12_LINK: 23,
          H12_REC: 50,
          H12_STRA: 50,
          P1_PLAN: 0,
          P1_EXEC: 31,
          P1_LOG: 50,
          P1_ADJ: 50,
        }),
        q12: [7],
        q14: [2],
      }),
    );
    expect(result.ranked.map((fit) => [fit.code, fit.fit, fit.hope])).toEqual([
      ["GROW", 30.4, 0],
      ["GOAL", 30.4, 20],
    ]);
  });

  test("tie: larger hope first (23 r18), then lower related mean (23 r19), then code order (23 r20)", () => {
    // GOAL: difficulty 50. PERF: hope 20 + deficit 30. Both 50, PERF has hope.
    const byHope = recommendServices(
      input({
        areaScores: scoresOf("H12", 90, { H12_PERF: 0 }),
        q10: [3, 7],
        q14: [5],
      }),
    );
    expect(byHope.ranked.map((fit) => [fit.code, fit.fit])).toEqual([
      ["PERF", 50],
      ["GOAL", 50],
    ]);

    // every fit is 0 (all areas at 50 or above), lowest related mean first
    const byMean = recommendServices(
      input({
        areaScores: scoresOf("H12", 90, {
          MIND_RECV: 50,
          H12_DEEP: 51,
          H12_LINK: 51,
          H12_REC: 52,
        }),
      }),
    );
    expect(codes(byMean)).toEqual(["CALL", "DEEP"]);

    const byCode = recommendServices(
      input({ areaScores: scoresOf("H12", 100) }),
    );
    expect(codes(byCode)).toEqual(["GOAL", "PERF"]);
  });

  test("candidate scope per track and join month (07 C16-C25)", () => {
    // PERF, DEEP, SELF, GROW would each win here; only the scope decides
    const wants = {
      q12: [1, 3, 5, 7, 9, 11],
      q14: [5, 6, 7],
      areaScores: scoresOf("H12", 0),
    };
    const h3 = (patch: Partial<ServiceInput>) =>
      input({
        ...patch,
        areaScores: scoresOf("H3", 0),
        q12: [1, 3, 5, 7, 9, 11],
        q14: [5, 6, 7],
      });
    const GRADE_H3 = 5; // 고3
    const GRADE_REPEAT = 6; // N수
    const GRADE_M3 = 2; // 중3

    // 고1 and 고2: all six, scope ALL
    const h12 = recommendServices(input(wants));
    expect(h12.scope).toBe("ALL");
    expect(codes(h12)).not.toContain("GOAL");

    // 고3 joined before June: all six, month 5 vs 6 is the boundary (07 B23)
    const early = recommendServices(
      h3({ grade: GRADE_H3, joinedAt: "2026-05-31" }),
    );
    expect(early.scope).toBe("ALL");
    expect(codes(early)).not.toContain("CALL");

    // 고3 joined in June or later: GOAL and CALL only
    const late = recommendServices(
      h3({ grade: GRADE_H3, joinedAt: "2026-06-01" }),
    );
    expect(late.scope).toBe("G3LATE");
    expect(codes(late).sort()).toEqual(["CALL", "GOAL"]);

    // joinedAt null uses diagnosedAt (07 B24)
    const fallbackEarly = recommendServices(
      h3({ grade: GRADE_H3, joinedAt: null, diagnosedAt: "2026-05-20" }),
    );
    expect(fallbackEarly.scope).toBe("ALL");
    const fallbackLate = recommendServices(
      h3({ grade: GRADE_H3, joinedAt: null, diagnosedAt: "2026-11-09" }),
    );
    expect(fallbackLate.scope).toBe("G3LATE");

    // N수 and 중3: GOAL and CALL whatever the month
    const repeat = recommendServices(
      h3({ grade: GRADE_REPEAT, joinedAt: "2026-03-01" }),
    );
    expect(repeat.scope).toBe("NSU");
    expect(codes(repeat).sort()).toEqual(["CALL", "GOAL"]);

    const m3 = recommendServices(
      input({
        grade: GRADE_M3,
        areaScores: scoresOf("M3", 0),
        q12: [1, 3],
        q14: [5],
      }),
    );
    expect(m3.scope).toBe("M3");
    expect(codes(m3).sort()).toEqual(["CALL", "GOAL"]);
  });

  test("고3 전기 is joined before June 1 of the current 고3 school year (07 B23, lead decision W5)", () => {
    const scope = (joinedAt: string, diagnosedAt: string) =>
      recommendServices(
        input({
          grade: 5, // 고3
          joinedAt,
          diagnosedAt,
          areaScores: scoresOf("H3", 0),
        }),
      ).scope;
    // joined in September of an earlier school year (고2): 전기
    expect(scope("2025-09-01", "2026-04-10")).toBe("ALL");
    // January and February still belong to the previous school year (R13)
    expect(scope("2026-05-01", "2027-02-10")).toBe("ALL");
    expect(scope("2026-07-01", "2027-02-10")).toBe("G3LATE");
    expect(scope("2027-01-15", "2027-02-10")).toBe("G3LATE");
  });

  test("temperament care pins CALL to rank 1, best of the rest second (07 B32)", () => {
    // GOAL 50 would lead, CALL is 0
    const base = {
      areaScores: scoresOf("H12", 90),
      q10: [3, 7],
    };
    expect(codes(recommendServices(input(base)))[0]).toBe("GOAL");

    const care = recommendServices(input({ ...base, counsel: true }));
    expect(codes(care)).toEqual(["CALL", "GOAL"]);
    expect(care.counselPinned).toBe(true);

    expect(recommendServices(input(base)).counselPinned).toBe(false);
  });

  test("an excluded service is dropped before the care pin and the next rank fills the slot", () => {
    const base = { areaScores: scoresOf("H12", 90), q10: [3, 7] };
    const open = recommendServices(input({ ...base, counsel: true }));
    expect(codes(open)).toEqual(["CALL", "GOAL"]);

    const closed = recommendServices(
      input({ ...base, counsel: true, excludedServices: ["CALL"] }),
    );
    expect(codes(closed)).toHaveLength(2);
    expect(codes(closed)).not.toContain("CALL");
    expect(closed.counselPinned).toBe(false);
    expect(codes(closed)[0]).toBe("GOAL");
  });

  test("with CALL excluded, M3 NSU and G3LATE keep only GOAL", () => {
    const only = (patch: Partial<ServiceInput>) =>
      codes(recommendServices(input({ excludedServices: ["CALL"], ...patch })));
    expect(only({ grade: 2, areaScores: scoresOf("M3", 90) })).toEqual([
      "GOAL",
    ]);
    expect(only({ grade: 6, areaScores: scoresOf("H3", 90) })).toEqual([
      "GOAL",
    ]);
    expect(
      only({
        grade: 5,
        areaScores: scoresOf("H3", 90),
        joinedAt: "2026-07-01",
      }),
    ).toEqual(["GOAL"]);
  });

  test("care is not applied for a simple response or a temperament caution (07 B34, 18 r27)", () => {
    const base = { q10: [3, 7], counsel: true };
    const simple = recommendServices(
      input({
        ...base,
        reliability: { diagnosis: "SIMPLE", temperament: "NORMAL" },
      }),
    );
    expect(codes(simple)[0]).toBe("GOAL");
    expect(simple.counselPinned).toBe(false);

    const caution = recommendServices(
      input({
        ...base,
        reliability: { diagnosis: "GOOD", temperament: "CAUTION" },
      }),
    );
    expect(codes(caution)[0]).toBe("GOAL");
    expect(caution.counselPinned).toBe(false);
  });

  test("copy layer flag: 고3 and N수 rows prefer their own copy (spec row 114)", () => {
    expect(recommendServices(input()).preferTrackCopy).toBe(false);
    const h3 = input({ grade: 5, areaScores: scoresOf("H3", 90) });
    expect(recommendServices(h3).preferTrackCopy).toBe(true);
    const repeat = input({ grade: 6, areaScores: scoresOf("H3", 90) });
    expect(recommendServices(repeat).preferTrackCopy).toBe(true);
  });

  test("a missing area score is an error, not a default", () => {
    expect(() =>
      recommendServices(input({ areaScores: { P1_GOAL: 50 } })),
    ).toThrow("missing score");
  });
});
