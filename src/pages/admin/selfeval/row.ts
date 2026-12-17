// 서버 계약(GET /api/admin/selfeval-sessions)의 행 모양과 표시 변환.
export {
  canRecover,
  ledgerLabel,
  SESSION_STATUS_OPTIONS as SELFEVAL_STATUS_OPTIONS,
  statusLabel,
  stepStatusLabel,
} from "@/pages/admin/shared/sessionLabels";

import type {
  SelfevalSessionDetail,
  SelfevalSessionItem,
} from "#shared/selfeval-session/contract.js";

export type { SelfevalSessionItem };
export type SelfevalTerminal = NonNullable<SelfevalSessionItem["terminal"]>;
type ReportType = SelfevalSessionDetail["reports"][number]["type"];

const SELFEVAL_STEP_COUNT = 6;

const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  generation: "생성본",
  edited: "편집본",
  verification: "검증 리포트",
  final: "최종본",
};

const AREA_LABELS: Record<string, string> = {
  subject: "교과",
  autonomy: "자율",
  club: "동아리",
  career: "진로",
};

export function reportTypeLabel(type: ReportType): string {
  return REPORT_TYPE_LABELS[type];
}

export function areaLabel(area: string | null): string {
  if (!area) return "-";
  return AREA_LABELS[area] ?? area;
}

export function stepLabel(step: number): string {
  return `${step}/${SELFEVAL_STEP_COUNT}`;
}

export function terminalLabel(terminal: SelfevalTerminal | null): string {
  if (!terminal) return "-";
  return terminal.step
    ? `${terminal.reason} (${terminal.step})`
    : terminal.reason;
}
