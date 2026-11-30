// 코칭 판정 엔진과 그 입력(자료 읽기, 문구, 학습진단 상세)이 함께 쓰는 서버 타입. HTTP 를 넘는 모양은 shared/console 의 zod 계약에 둔다.

import type { DiagnosisV3Scores } from "../../../src/lib/diagnosis-v3/index.js";
import type { EXECUTION_AREAS, READINESS_AREAS } from "./coaching.js";
import type { Urgency } from "./diagnosisStatus.js";
import type { GoalWeek } from "./goalRate.js";
import type { ServiceKey } from "./serviceUsage.js";

export type AreaCode =
  | (typeof EXECUTION_AREAS)[number]
  | (typeof READINESS_AREAS)[number];

export type AreaScores = Record<AreaCode, number>;

/**
 * 버전 태그가 있는 영역 점수. 영역 집합이 버전과 트랙마다 달라(v2 는 12영역 고정, v3 는 공통 7 + 트랙 6 + MIND 3)
 * 한 타입으로 묶지 않는다. 버전이 다른 두 값은 서로 비교하지 않는다.
 */
export type DiagnosisAreas =
  | { version: "v2"; areas: AreaScores }
  | { version: "v3"; scores: DiagnosisV3Scores };

export type GrowthAxisKey = "A" | "B" | "C" | "D" | "E";

export type GradeCurve = "rising" | "flat" | "falling" | "not_judgeable";

export type TopicFit = "fit" | "normal" | "off";

/** 학습진단 성적 흐름 코드 중 점수에 쓰는 것. 비교 자료 부족은 null 로 보낸다(결정 4). */
export type DiagnosisTrend = "up" | "flat" | "partial_down";

/** 성장설계 한 축의 판정과 기록 건수(연결표 r27). 고1 B 처럼 없어도 되는 항목은 optional. */
export interface GrowthAxisState {
  verdict: "confirmed" | "caution" | "none";
  count: number;
  required: number;
  optional?: boolean;
}

/** 학습진단 한 영역. 버전과 상관없이 소비처가 읽는 값만 담는다(이름, 점수, 쪽, 상태 이름, 보강 단계 문구). */
export interface DiagnosisViewArea {
  name: string;
  score: number;
  group: "execution" | "readiness";
  state: string;
  /** 영역의 첫 단계, 둘째 단계 순서. */
  steps: string[];
}

/** 학습진단의 버전 공통 값. v2 는 12영역 라벨에서, v3 는 payload.scores 에서 채운다. */
export interface DiagnosisOverview {
  urgency: Urgency;
  /** 학습 실행 역량: v2 는 1쪽 6영역 평균, v3 는 1쪽 총점. */
  executionAvg: number;
  /** 학교생활 준비도: v2 는 2쪽 6영역 평균, v3 는 2쪽 총점. */
  readinessAvg: number;
  /** 1쪽 영역 뒤에 2쪽 영역 순서. */
  areas: DiagnosisViewArea[];
}

/** 서비스별 자료. 서비스를 쓰지 않으면 null. 자료가 없는 지표는 이 모양에 아예 없다(결정 4). */
export interface CoachingMetrics {
  used: Record<ServiceKey, boolean>;
  diagnosis: { areas: AreaScores; trend: DiagnosisTrend | null } | null;
  /** 버전 공통 학습진단 값. 없으면 diagnosis(v2)에서 읽는다. v3 는 이 값만 있다. */
  diagnosisView?: DiagnosisOverview | null;
  goal: {
    week: GoalWeek;
    /** 입력 내신 변화, 입력 모의고사 백분위 변화(연결표 r41, r42)를 0~100 으로 바꾼 값. */
    naesinChangeScore: number | null;
    mockChangeScore: number | null;
  } | null;
  growth: {
    axes: Record<GrowthAxisKey, GrowthAxisState | null>;
    curve: GradeCurve | null;
  } | null;
  performance: {
    avgScore: number | null;
    tasks: number;
    feedbackDone: number;
  } | null;
  inquiry: { topicFit: TopicFit | null; reportScore: number | null } | null;
  selfeval: { verifyScore: number | null } | null;
}
