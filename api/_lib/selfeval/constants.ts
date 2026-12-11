import type {
  AnalysisField,
  Area,
  GrowthStage,
  LinkType,
  ModelStepKey,
  ParagraphRole,
} from "#api/_lib/selfeval/types.js";

export const AREA_LABELS: Record<Area, string> = {
  subject: "교과",
  autonomy: "자율",
  club: "동아리",
  career: "진로",
};

export const MODEL_STEP_KEYS: readonly ModelStepKey[] = [
  "link",
  "analyze",
  "write",
  "verify",
];

export const GROWTH_STAGE_LABELS: Record<GrowthStage, string> = {
  seed: "씨앗",
  flower: "개화",
  bloom: "만개",
};

// ---------------------------------------------------------------------------
// 활동 기록 연계(명세 No.174~196)
// ---------------------------------------------------------------------------

export const LINK_TYPES = [
  "inherit",
  "deepen",
  "borrow_method",
  "complement",
  "background",
  "area_extend",
  "grade_continue",
] as const;

export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  inherit: "이어받음",
  deepen: "같은 질문 심화",
  borrow_method: "방법 빌림",
  complement: "관점 보완",
  background: "배경 개념",
  area_extend: "영역 확장",
  grade_continue: "학년 이어짐",
};

/** 창체 영역 자기평가에서 교과 기록이 쓸 수 있는 유형(명세 No.187). */
export const CREATIVE_SUBJECT_LINK_TYPES: readonly LinkType[] = [
  "borrow_method",
  "background",
  "area_extend",
];

// ---------------------------------------------------------------------------
// 11항목 분석(명세 No.37~43)
// ---------------------------------------------------------------------------

export const ANALYSIS_FIELDS = [
  "motive",
  "concept",
  "action",
  "method",
  "result",
  "role",
  "collaboration",
  "learning",
  "career",
  "limitation",
  "next",
] as const;

/**
 * 본문 생성 입력과 문장 근거로 쓸 수 있는 항목. 다음 단계(next)는 분석에 저장해 두었다가
 * 리포트의 다음 단계 제안에만 쓰므로 본문에는 쓰지 않는다(명세 No.37).
 */
export const BODY_EVIDENCE_FIELDS: readonly AnalysisField[] =
  ANALYSIS_FIELDS.filter((f) => f !== "next");

export const ANALYSIS_FIELD_LABELS: Record<AnalysisField, string> = {
  motive: "계기",
  concept: "교과 개념",
  action: "한 일",
  method: "방법",
  result: "결과와 근거",
  role: "역할",
  collaboration: "협업",
  learning: "배운 점",
  career: "진로 연결",
  limitation: "한계",
  next: "다음 단계",
};

export const PARAGRAPH_ROLE_LABELS: Record<ParagraphRole, string> = {
  link: "연계 발전 지점",
  process: "과정",
  judgment: "판단",
  wrap: "정리",
};

export const GROWTH_STALE_DAYS = 180;

export const FIT_AUTO_SELECT_THRESHOLD = 40;

export const CANDIDATE_LIMIT = 20;

export const MAX_SELECTED_ACTIVITIES = 8;

export const MIN_SELECTED_ACTIVITIES = 3;

export const CHARS_PER_ACTIVITY = 70;

/** 연계 판정 2차에 넣는 기록 수의 상한. 8건이면 쌍이 28개다(명세 No.184). */
export const MAX_PAIR_RECORDS = 8;

export const FALLBACK_SELECT_COUNT = 3;

export const MAX_REGENERATIONS = 3;

export const MAX_MODEL_ATTEMPTS_PER_STEP = 10;

export const DEFAULT_TARGET_CHARS = 500;

export const TARGET_TOLERANCE = 0.05;

export const MIN_LENGTH_CHARS = 400;

export const MIN_SENTENCES = 4;

export const CLICHE_DENSITY_MAX = 2.0;

export const SHORT_TARGET_MAX = 300;
