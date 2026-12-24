// 성장설계 앱 화면이 둘 이상의 파일에서 함께 쓰는 타입. 한 파일만 쓰는 타입은 그 파일 맨 위에 둔다.

import type { studentProfileBody } from "@winning/shared/student-profile/contract.js";
import type { z } from "zod";
import type {
  GRADES,
  SCHOOL_TYPES,
} from "@/components/growth/start/startLogic";
import type { StepProgress } from "@/lib/growth/api";
import type { TenantBlockReason } from "@/lib/tenantBlock";

/** unreadable: 추출은 돌았지만 글자를 읽지 못함. 화면은 직접 입력 폼으로 안내한다. */
export type UploadOutcome = "ok" | "failed" | "limit" | "unreadable";

export type GenerationAction = "retry" | "start" | "pricing" | "report";

type GenerationPhase =
  | "idle"
  | "running"
  | "waiting"
  | "failed"
  | "terminal"
  | "done";

export interface GenerationState {
  phase: GenerationPhase;
  progress: StepProgress[];
  /** 지금 실행 중이거나 멈춘 단계(1~8). */
  currentStep: number;
  /** 현재 단계의 모델 호출 누계(상한 10). */
  attempts: number;
  issues: unknown;
  /** 마지막 실패의 서버 코드. 네트워크는 NETWORK, 타임아웃은 TIMEOUT. */
  errorCode: string | null;
  errorMessage: string | null;
  /** 마지막 실패 응답의 스쿨멘토 기관 거부 사유. 위닝은 null. */
  tenantReason: TenantBlockReason | null;
  charged: boolean | null;
  completion: { issuedAt: string; planItemCount: number } | null;
}

export type SectionFormat =
  | "table"
  | "prose"
  | "diagram"
  | "bar"
  | "line"
  | "list";

export type SectionBadge = "fact" | "proposal";

export interface SectionView {
  id: string;
  part: 1 | 2 | 3;
  title: string;
  /** 허용 집합 밖이면 null. 본문 대신 자료 없음을 그린다. */
  format: SectionFormat | null;
  /** 서버가 주지 않았거나 모르는 값이면 null. 배지를 그리지 않는다. */
  badge: SectionBadge | null;
  status: "ok" | "no_data";
  evidenceCount: number;
  body: unknown;
  reason: string | null;
  formula: string | null;
}

export type SaveState =
  | { phase: "idle" }
  | { phase: "saving" }
  | { phase: "saved"; savedAt: number }
  | { phase: "error" };

export type SaveFailure = "locked" | "closed" | "entitlement" | "failed";

/** 프리필 출처. 배지 문구는 PREFILL_BADGE 가 정한다. */
export type AnswerOrigin = "previous" | "diagnosis" | "activity";

/** 시작 화면 프로필 카드와 폼이 보여 주는 값. 모르면 null. */
export interface ProfileValues {
  schoolType: (typeof SCHOOL_TYPES)[number] | null;
  admissionYear: number | null;
  grade: (typeof GRADES)[number] | null;
  semester: 1 | 2 | null;
  career: string | null;
  department: string | null;
  universities: string[];
}

/** 시작 화면 프로필 저장 본문(PUT /api/student-profile). 이 화면은 칸을 모두 보낸다. */
export type ProfileSavePayload = Required<z.input<typeof studentProfileBody>>;
