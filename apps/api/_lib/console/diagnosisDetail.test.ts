// W9a 학습진단 상세 창의 내용(지표 세 칸, 요약 문장, 12개 영역 줄, 우선순위 표).

import {
  AREAS as AREA_INFO,
  P1_CODES,
  P2_CODES,
} from "@winning/core/diagnosis-v3/codes.js";
import { sheetRows } from "@winning/core/diagnosis-v3/sheet.js";
import { COPY_TEXT } from "@winning/core/diagnosis-v3/source/copyText.js";
import { describe, expect, test } from "vitest";
import type { DiagnosisMeta } from "#api/_lib/console/coachingData.js";
import {
  copyOf,
  diagnosisDetail,
  requireRow,
} from "#api/_lib/console/diagnosisDetail.js";
import { v3Scores } from "#api/_lib/console/diagnosisV3TestKit.js";
import type { AreaScores } from "#api/_lib/console/types.js";

const AREAS: AreaScores = {
  GOAL: 64,
  PLAN: 60,
  EXEC: 62,
  TIME: 61,
  FEEDBACK: 63,
  STABILITY: 62,
  SUBJECT: 74,
  INQUIRY: 62,
  RECORD: 70,
  PERFORM: 78,
  STRATEGY: 66,
  ACTIVITY: 76,
};
const flat = (execution: number, readiness: number): AreaScores => ({
  GOAL: execution,
  PLAN: execution,
  EXEC: execution,
  TIME: execution,
  FEEDBACK: execution,
  STABILITY: execution,
  SUBJECT: readiness,
  INQUIRY: readiness,
  RECORD: readiness,
  PERFORM: readiness,
  STRATEGY: readiness,
  ACTIVITY: readiness,
});
const META: DiagnosisMeta = {
  schoolType: "일반고",
  gpa: "2.60등급(5등급제)",
  gradeTrend: "상승",
  diagnosedAt: "2026.03.10",
};

describe("diagnosisDetail metrics", () => {
  test("two averages carry the previous diagnosis as sub text", () => {
    const d = diagnosisDetail(AREAS, flat(58, 69), META);
    expect(d.metrics[0]).toEqual({
      label: "학습 실행 역량(6영역 평균)",
      value: "62점",
      sub: "직전 진단 58점",
    });
    expect(d.metrics[1]).toEqual({
      label: "학교생활 준비도",
      value: "71점",
      sub: "직전 진단 69점",
    });
  });

  test("with one report there is no previous diagnosis text", () => {
    const d = diagnosisDetail(AREAS, null, META);
    expect(d.metrics[0]).not.toHaveProperty("sub");
    expect(d.metrics[1]).not.toHaveProperty("sub");
  });

  test("urgency block counts the areas under 40 across all 12", () => {
    const none = diagnosisDetail(AREAS, null, META).metrics[2];
    expect(none).toEqual({
      label: "학습진단 긴급도",
      value: "보통",
      sub: "40점 미만 영역 0개",
    });
    const one = diagnosisDetail({ ...AREAS, RECORD: 38 }, null, META)
      .metrics[2];
    expect(one).toEqual({
      label: "학습진단 긴급도",
      value: "매우 높음",
      sub: "40점 미만 영역 1개",
    });
  });
});

describe("diagnosisDetail summary", () => {
  test("joins the report facts and the most urgent execution area", () => {
    expect(diagnosisDetail(AREAS, null, META).summary).toBe(
      "학교 유형 일반고, 전체 평균 내신 2.60등급(5등급제), 성적 흐름 상승, 진단일 2026.03.10. 가장 시급한 영역 계획 설계 60점, 목표까지 15점",
    );
  });

  test("leaves out the pieces the report did not fill", () => {
    const meta = { ...META, gpa: null, schoolType: null };
    expect(diagnosisDetail(AREAS, null, meta).summary).toBe(
      "성적 흐름 상승, 진단일 2026.03.10. 가장 시급한 영역 계획 설계 60점, 목표까지 15점",
    );
    expect(diagnosisDetail(AREAS, null, null).summary).toBe(
      "가장 시급한 영역 계획 설계 60점, 목표까지 15점",
    );
  });

  test("drops the target clause when the weakest area is 75 or more", () => {
    expect(diagnosisDetail(flat(80, 80), null, null).summary).toBe(
      "가장 시급한 영역 목표 설정 80점",
    );
  });
});

describe("diagnosisDetail areas", () => {
  test("12 rows, execution then readiness, with state and first step, target 75 only on execution", () => {
    const { bars } = diagnosisDetail(AREAS, null, META);
    expect(bars).toHaveLength(12);
    expect(bars[1]).toEqual({
      group: "execution",
      name: "계획 설계",
      score: 60,
      status: "보통",
      firstStep: "월간 계획을 주간, 일간으로 분해",
      target: 75,
    });
    expect(bars[6]).toEqual({
      group: "readiness",
      name: "교과 관리",
      score: 74,
      status: "양호",
      firstStep: "과목별 성적 추이 정리",
    });
    expect(bars.slice(0, 6).every((a) => a.target === 75)).toBe(true);
    expect(bars.slice(6).some((a) => "target" in a)).toBe(false);
  });
});

describe("diagnosisDetail readiness order", () => {
  test("readiness rows follow the W9a design order", () => {
    const { bars } = diagnosisDetail(AREAS, null, META);
    expect(bars.slice(6).map((b) => b.name)).toEqual([
      "교과 관리",
      "탐구 심화",
      "기록 정리",
      "수행 대응",
      "입시 전략",
      "활동 연계",
    ]);
  });
});

describe("diagnosisDetail priorities", () => {
  test("execution areas ascending by score, 1순위 to 4순위, 점검, 유지, ties in radar order", () => {
    const { priorities } = diagnosisDetail(AREAS, null, META);
    expect(priorities.heading).toBe("학습 실행 역량 우선순위");
    expect(priorities.columns).toEqual([
      "순위",
      "영역",
      "점수",
      "상태",
      "먼저 할 것",
    ]);
    expect(priorities.rows).toEqual([
      ["1순위", "계획 설계", "60점", "보통", "월간 계획을 주간, 일간으로 분해"],
      ["2순위", "시간 관리", "61점", "보통", "고정 일정 먼저 입력"],
      ["3순위", "실행 지속", "62점", "보통", "하루 최소 학습량 설정"],
      ["4순위", "학습 안정", "62점", "보통", "최소 학습량 유지"],
      [
        "점검",
        "학습 피드백",
        "63점",
        "보통",
        "오답 원인 4분류(개념, 적용, 실수, 시간 부족)",
      ],
      ["유지", "목표 설정", "64점", "보통", "목표 대학, 학과 조사"],
    ]);
  });
});

describe("diagnosisDetail with v3 scores", () => {
  const v3 = (options = {}) => ({
    version: "v3" as const,
    scores: v3Scores(options),
  });

  test("metrics show the stored page totals, the engine urgency, and a previous only from the same version", () => {
    const d = diagnosisDetail(
      v3({ level: "L3" }),
      v3({ total1: 55.4, total2: 50.5 }),
      null,
    );
    expect(d.metrics).toEqual([
      {
        label: "학습 실행 역량(종합점수)",
        value: "62점",
        sub: "직전 진단 55점",
      },
      { label: "학교생활 준비도", value: "63점", sub: "직전 진단 51점" },
      { label: "학습진단 긴급도", value: "높음", sub: "긴급도 점수 20점" },
    ]);
    // v2 previous beside a v3 diagnosis is never compared
    const mixed = diagnosisDetail(v3(), flat(58, 69), null);
    expect(
      mixed.metrics.every(
        (m) => m.sub === undefined || !m.sub.startsWith("직전"),
      ),
    ).toBe(true);
    // v3 previous beside a v2 diagnosis is never compared either
    const back = diagnosisDetail(AREAS, v3(), META);
    expect(back.metrics[0]?.sub).toBeUndefined();
  });

  test("bars are the 7 common areas then the 6 track areas with sheet labels, state labels and the ACT1 first step", () => {
    const { bars } = diagnosisDetail(v3({ track: "H12" }), null, null);
    const codes = [...P1_CODES, ...P2_CODES.H12];
    expect(bars.map((b) => b.name)).toEqual(
      codes.map((c) => AREA_INFO[c].label),
    );
    expect(bars.map((b) => b.group)).toEqual([
      ...P1_CODES.map(() => "execution"),
      ...P2_CODES.H12.map(() => "readiness"),
    ]);
    expect(bars[3]).toMatchObject({
      score: 40,
      status: "취약",
      target: 75,
      firstStep: COPY_TEXT.AREA_P1_EXEC_ACT1,
    });
    const subj = bars.find((b) => b.name === AREA_INFO.H12_SUBJ.label);
    expect(subj).toMatchObject({
      score: 74,
      status: "양호",
      firstStep: COPY_TEXT.AREA_H12_SUBJ_ACT1,
    });
    expect(subj?.target).toBeUndefined();
    // 06 r8: the target score is 75
    expect(String(sheetRows("06_임계값").find((r) => r.r === 8)?.c[2])).toBe(
      "75",
    );
  });

  test("priority table follows 06 r35-r37: low to high, 1~4순위, then 유지 at 70+ else 점검", () => {
    const { priorities } = diagnosisDetail(v3(), null, null);
    expect(priorities.rows.map((r) => [r[0], r[1]])).toEqual([
      ["1순위", AREA_INFO.P1_EXEC.label],
      ["2순위", AREA_INFO.P1_PRIO.label],
      ["3순위", AREA_INFO.P1_PATT.label],
      ["4순위", AREA_INFO.P1_GOAL.label],
      ["점검", AREA_INFO.P1_LOG.label],
      ["유지", AREA_INFO.P1_PLAN.label],
      ["유지", AREA_INFO.P1_ADJ.label],
    ]);
  });

  test("summary names the first of the engine order with the gap to the target", () => {
    const { summary } = diagnosisDetail(v3(), null, null);
    expect(summary).toBe(
      `가장 시급한 영역 ${AREA_INFO.P1_EXEC.label} 40점, 목표까지 35점`,
    );
  });

  test("every track yields 13 bars, each with a first step from the sheet copy", () => {
    for (const track of ["M3", "H12", "H3"] as const) {
      const { bars } = diagnosisDetail(v3({ track }), null, null);
      expect(bars).toHaveLength(13);
      for (const b of bars) expect(b.firstStep).toBeTruthy();
    }
  });
});

describe("sheet and copy lookups never fall back (N1)", () => {
  test("a missing copy id throws instead of returning undefined", () => {
    expect(() => copyOf("AREA_NOPE_ACT1")).toThrow("AREA_NOPE_ACT1");
    expect(copyOf("AREA_P1_EXEC_ACT1")).toBe(COPY_TEXT.AREA_P1_EXEC_ACT1);
  });

  test("a missing sheet row throws instead of using an empty row", () => {
    expect(() => requireRow("06_임계값", 9999)).toThrow("06_임계값 r9999");
    expect(requireRow("06_임계값", 37).r).toBe(37);
  });
});
