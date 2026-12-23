import type {
  GoalDailyRecord,
  GoalProbsBlock,
  GoalRecordCooldown,
  GoalRecordSummary,
  GoalTomorrowTargets,
} from "@winning/shared/goal/daily-record.js";
import type { MockSubjectState } from "@/context/GoalOnboardingContext";
import type { TenantBlockReason } from "@/lib/tenantBlock";

// 내신 섹션 상태 — 고정 4회차 체크박스 방식(구)에서 "마지막 시험 1개 선택 + 그
// 시험까지의 전체 평균 + 최근 시험별 과목군" 방식(신)으로 재설계했다(qa3-held-high-design.md
// §2). lastExam이 ""면 "아직 없음"이고, 그 경우에만 priorNaesinGrade를 쓴다(학년별로 도메인이
// 다르다 — 고1은 중학교 평균 점수 0~100, 고2·고3은 평균 등급 1~9. Step4Naesin이 분기한다).
/** 온보딩 학년. m1~m3 은 중학생, null 은 아직 고르지 않은 상태. */
export type Grade = "g1" | "g2" | "g3" | "m1" | "m2" | "m3" | null;

export interface NaesinState {
  lastExam: string;
  overall: string;
  priorNaesinGrade: string;
  // NAESIN_EXAM_FLOW 12개 키 전부를 항상 채워 둔다 — "마지막 시험"을 바꿔도 다른 시험에
  // 입력해 둔 과목군 값이 사라지지 않게 하기 위해서다(구 naesin[key] 관례와 동일한 이유).
  exams: Record<string, NaesinExamState>;
}

// 모의고사 섹션 상태 — 고정 4회차(3/6/9/10월, 학년 무구분) 방식(구)에서 학년별 전체
// 시퀀스(MOCK_FLOW, 고3 5・7모 포함) 방식(신)으로 재설계했다. track은 회차마다 따로 두지
// 않고 섹션 전체에서 하나만 고른다(원본과 동일 — 탐구 선택 과목은 학년 내내 거의 바뀌지
// 않는다는 전제).
export interface MockState {
  lastRound: string;
  track: "과탐" | "사탐" | "";
  rounds: Record<string, MockRoundState>;
}

export type NaesinGroups = Record<string, NaesinGroupState>;

export interface NaesinExamState {
  groups: NaesinGroups;
}

export interface MockRoundState {
  kor: MockSubjectState;
  math: MockSubjectState;
  eng: { grade: string };
  tam1: MockSubjectState;
  tam2: MockSubjectState;
}

// QA 행290 재설계 — 과목군 1개 항목. avg는 직접 입력 또는 subjects[]에서 자동 산출한
// 값(둘 다 string, 서버 전송 직전에만 숫자로 접는다). subjects가 비어 있으면 avg를
// 그대로 쓰고, subjects가 있으면 그 평균이 avg를 덮어쓴다(NaesinGroupRow가 갱신).
export interface NaesinGroupState {
  avg: string;
  subjects: { name: string; grade: string }[];
}

/** 이용 거부. 스쿨멘토 화면이 결정 99 문구를 고르도록 서버의 기관 거부 사유를 싣는다(위닝은 null). */
export interface NotAllowed {
  kind: "not-allowed";
  tenantReason: TenantBlockReason | null;
}

export type FetchTodayGoalRecordResult =
  | { kind: "no-session" }
  | NotAllowed
  | { kind: "not-active" }
  | {
      kind: "success";
      record: GoalDailyRecord | null;
      probs: GoalProbsBlock;
      cooldown: GoalRecordCooldown | null;
      summary: GoalRecordSummary | null;
      tomorrowTargets: GoalTomorrowTargets;
    }
  | { kind: "error" };
