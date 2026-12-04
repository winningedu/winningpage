// 서버 계약(GET /api/admin/selfeval-sessions)의 행 모양과 표시 변환.
import type {
  SelfevalSessionDetail,
  SelfevalSessionItem,
} from "../../../../shared/selfeval-session/contract.js";

export type { SelfevalSessionItem };
export type SelfevalTerminal = NonNullable<SelfevalSessionItem["terminal"]>;
type StepStatus = SelfevalSessionItem["progress"][number]["status"];
type ReportType = SelfevalSessionDetail["reports"][number]["type"];

const SELFEVAL_STEP_COUNT = 6;

export const SELFEVAL_STATUS_OPTIONS = [
  "draft",
  "in_progress",
  "completed",
  "archived",
] as const;

const STATUS_LABELS: Record<string, string> = {
  draft: "초안",
  in_progress: "진행 중",
  completed: "완료",
  archived: "종결",
};

const STEP_STATUS_LABELS: Record<StepStatus, string> = {
  pending: "대기",
  running: "진행 중",
  ok: "완료",
  failed: "실패",
};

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

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function stepStatusLabel(status: StepStatus): string {
  return STEP_STATUS_LABELS[status];
}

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

export function ledgerLabel(
  row: Pick<SelfevalSessionItem, "ledgerId" | "ledgerReversedAt">,
): string {
  if (!row.ledgerId) return "없음";
  return row.ledgerReversedAt ? "복구됨" : "차감";
}

export function terminalLabel(terminal: SelfevalTerminal | null): string {
  if (!terminal) return "-";
  return terminal.step
    ? `${terminal.reason} (${terminal.step})`
    : terminal.reason;
}

export function canRecover(
  row: Pick<SelfevalSessionItem, "status" | "terminal">,
): boolean {
  return row.status === "archived" && row.terminal !== null;
}
