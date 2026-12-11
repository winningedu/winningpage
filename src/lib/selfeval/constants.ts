import { ANALYSIS_FIELDS } from "#shared/selfeval/contract.js";
import type {
  AnalysisField,
  Area,
  GrowthStage,
  LinkType,
} from "@/lib/selfeval/types.js";

export const AREA_LABELS: Record<Area, string> = {
  subject: "교과",
  autonomy: "자율",
  club: "동아리",
  career: "진로",
};

export const GROWTH_STAGE_LABELS: Record<GrowthStage, string> = {
  seed: "씨앗",
  flower: "개화",
  bloom: "만개",
};

/** 본문 근거로 쓸 수 있는 항목. 다음 단계(next)는 본문에 쓰지 않는다(명세 No.37). 서버 types.ts 와 같다. */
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

export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  inherit: "이어받음",
  deepen: "같은 질문 심화",
  borrow_method: "방법 빌림",
  complement: "관점 보완",
  background: "배경 개념",
  area_extend: "영역 확장",
  grade_continue: "학년 이어짐",
};

// ---------------------------------------------------------------------------
// 화면 상수
// ---------------------------------------------------------------------------

export const MAX_SUPPORT_ACTIVITIES = 2;

export const MAX_REGENERATIONS = 3;

export const MAX_MODEL_ATTEMPTS_PER_STEP = 10;

export const DEFAULT_TARGET_CHARS = 500;

export const TARGET_TOLERANCE = 0.05;
