export {
  ANALYSIS_FIELD_LABELS,
  BODY_EVIDENCE_FIELDS,
} from "@winning/shared/selfeval/contract.js";

import type { Area, GrowthStage, LinkType } from "@/lib/selfeval/types.js";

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
