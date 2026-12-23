// 심화탐구 화면 컴포넌트가 함께 쓰는 타입. 계약 타입은 apps/web/src/lib/inquiry/types.ts(packages/shared/inquiry 의 zod 스키마)에서 온다.

import type { TEXT_KEYS } from "@/components/inquiry/finalize/finalizeLogic";
import type {
  Area,
  AssetInput,
  GradeLabel,
  Reliability,
  Semester,
} from "@/lib/inquiry/types";
import type { TenantBlockReason } from "@/lib/tenantBlock";

/** 확정 폼의 글 칸 키. */
export type TextKey = (typeof TEXT_KEYS)[number];

/** 폼 상태. 수치와 자료명은 줄 단위 입력 한 덩어리로 들고 있다. */
export type FormState = Record<TextKey, string> & {
  numbers: string;
  sources: string;
};

export interface InfoForm {
  gradeLabel: GradeLabel | null;
  semester: Semester | null;
  career: string;
  area: Area;
  subject: string;
  activityName: string;
}

export type InfoFormErrors = Partial<Record<keyof InfoForm, string>>;

export interface LocalAsset {
  /** 목록 안에서 유일한 키. 기록은 record:{id}, 나머지는 {kind}:{번호}. */
  key: string;
  input: AssetInput;
  reliability: Reliability;
  /** 목록에 보일 한 줄. 기록은 주제, 인터뷰는 1번 답, 한 줄은 본문. 없으면 빈 문자열. */
  summary: string;
}

// ── 제출 오류 분기 ──────────────────────────────────────────────────────

export type SubmitErrorView =
  | { kind: "quota"; tenantReason: TenantBlockReason | null }
  | { kind: "entitlement"; tenantReason: TenantBlockReason | null }
  | { kind: "locked"; text: string }
  | { kind: "message"; text: string };

export type ReportStatusKey = "confirmed" | "open" | "archived";

export type StatusFilter = "all" | ReportStatusKey;

export type CallOutcome =
  | { type: "ok" }
  | { type: "retry" }
  | { type: "failed"; attempts: number | null; issues: unknown[] }
  | { type: "terminal" }
  | { type: "noEntitlement"; tenantReason: TenantBlockReason | null }
  | { type: "roundLimit" }
  | { type: "topicNotInRound" }
  | { type: "sessionLocked" }
  | { type: "error"; message: string };
