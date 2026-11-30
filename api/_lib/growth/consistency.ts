/** 연결 신호: 과목 간 연계, 학년 간 연계, 축 일치(No.62). */
export type LinkSignal = "subject_link" | "grade_link" | "axis_match";

export interface ConsistencyActivity {
  id: string;
  signals: LinkSignal[];
  evidence?: string;
}

export type ConsistencyVerdict = "clear" | "splitting" | "scattered";

export interface ConsistencyResult {
  percent: number | null;
  linked: number;
  total: number;
  formula: string;
  verdict: ConsistencyVerdict | null;
  verdictLabel: string | null;
  criteria: string;
  smallSample: boolean;
}

export interface LinkedBreakdownItem {
  id: string;
  primarySignal: LinkSignal;
  signals: LinkSignal[];
}

export interface ConsistencyProjection {
  percent: number | null;
  verdict: ConsistencyVerdict | null;
}
// 성장설계 "방향 일관성" 지표(명세 No.59~62, 103, 149 / 시안 1-10).
// 순수 함수만 담는다. DB/네트워크 의존 없음.

/** 사용자 노출 명칭(고정). */
export const CONSISTENCY_LABEL = "방향 일관성";

/** 판정 구간 경계(No.60). 경계값은 상위 구간. */
const CLEAR_MIN = 60;
const SPLITTING_MIN = 35;

export const VERDICT_LABEL: Record<ConsistencyVerdict, string> = {
  clear: "뚜렷함",
  splitting: "갈리는 중",
  scattered: "흩어짐",
};

/** 연결 비율(%) 을 소수 첫째 자리로 반올림한다(No.59). */
function toPercent(linked: number, total: number): number {
  return Math.round((linked / total) * 1000) / 10;
}

/** 판정은 반올림 전 원비율을 정수 곱셈으로 비교한다. total 은 1 이상이어야 한다. */
function judge(linked: number, total: number): ConsistencyVerdict {
  if (linked * 100 >= CLEAR_MIN * total) return "clear";
  if (linked * 100 >= SPLITTING_MIN * total) return "splitting";
  return "scattered";
}

/** 판정 기준 안내 문구(고정). */
const CRITERIA =
  "60% 이상 뚜렷함 / 35% 이상 60% 미만 갈리는 중 / 35% 미만 흩어짐";

/** 표본이 이 값 미만이면 해석에 한계가 있다고 표시한다(No.149). */
const SMALL_SAMPLE_BELOW = 5;

/** 신호가 하나 이상인 활동 수. 다중 신호도 1건으로만 센다(No.62). */
export function countLinked(activities: ConsistencyActivity[]): number {
  return activities.filter((a) => a.signals.length > 0).length;
}

export function computeConsistency(
  activities: ConsistencyActivity[],
): ConsistencyResult {
  const total = activities.length;
  const linked = countLinked(activities);
  const base = {
    linked,
    total,
    criteria: CRITERIA,
    smallSample: total < SMALL_SAMPLE_BELOW,
  };
  if (total === 0) {
    return {
      ...base,
      percent: null,
      formula: "",
      verdict: null,
      verdictLabel: null,
    };
  }
  const percent = toPercent(linked, total);
  const verdict = judge(linked, total);
  return {
    ...base,
    percent,
    // 계산 근거 병기(No.61)
    formula: `연결 활동 ${linked}건 ÷ 전체 ${total}건 × 100 = ${percent}%`,
    verdict,
    verdictLabel: VERDICT_LABEL[verdict],
  };
}

/** 대표 신호 우선순위: 축 일치 > 과목 간 > 학년 간(시안 1-10). */
const SIGNAL_PRIORITY: LinkSignal[] = [
  "axis_match",
  "subject_link",
  "grade_link",
];

/** 연결로 센 활동 목록(시안 1-10 "연결로 센 활동" 표용). */
export function linkedBreakdown(
  activities: ConsistencyActivity[],
): LinkedBreakdownItem[] {
  const items: LinkedBreakdownItem[] = [];
  for (const a of activities) {
    const primarySignal = SIGNAL_PRIORITY.find((s) => a.signals.includes(s));
    if (primarySignal === undefined) continue;
    items.push({ id: a.id, primarySignal, signals: a.signals });
  }
  return items;
}

/**
 * 완료 시 변화 예측(No.103).
 * addedTotal 은 새로 생기는 활동 수(연결 여부 무관), addedLinked 는 그중 연결되는 수다.
 * addedLinked 가 addedTotal 보다 크면 addedTotal 로 맞춘다.
 */
export function projectConsistency(
  current: { linked: number; total: number } | null,
  addedLinked: number,
  addedTotal: number,
): ConsistencyProjection | null {
  if (current === null) return null;
  const clampedLinked = Math.min(addedLinked, addedTotal);
  const linked = current.linked + clampedLinked;
  const total = current.total + addedTotal;
  if (total === 0) return { percent: null, verdict: null };
  return { percent: toPercent(linked, total), verdict: judge(linked, total) };
}
