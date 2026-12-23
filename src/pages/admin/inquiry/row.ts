// 서버 계약(GET /api/admin/inquiry-sessions)의 행 모양과 표시 변환.
export {
  canRecover,
  ledgerLabel,
  SESSION_STATUS_OPTIONS as INQUIRY_STATUS_OPTIONS,
  statusLabel,
  stepStatusLabel,
} from "@/pages/admin/shared/sessionLabels";

import type { InquirySession } from "@winning/shared/inquiry-session/contract.js";

export type InquirySessionItem = InquirySession;
export type InquiryTerminal = NonNullable<InquirySession["terminal"]>;
type StepStatus = InquirySession["generation"]["modes"][string]["status"];

export interface InquiryModeRow {
  mode: string;
  label: string;
  status: StepStatus;
  attempts: number;
  issues: string[];
}

const INQUIRY_STEP_COUNT = 6;

// 서버 GenerationMode 와 같은 순서.
const MODE_LABELS: [string, string][] = [
  ["topic_recommendation", "주제 추천"],
  ["design_report", "설계 리포트"],
  ["evaluation_report", "평가 리포트"],
];

export function stepLabel(step: number): string {
  return `${step}/${INQUIRY_STEP_COUNT}`;
}

function modeLabel(mode: string): string {
  return MODE_LABELS.find(([key]) => key === mode)?.[1] ?? mode;
}

export function terminalLabel(terminal: InquiryTerminal | null): string {
  if (!terminal) return "-";
  return `${terminal.reason} (${modeLabel(terminal.mode)})`;
}

function issueText(issue: unknown): string {
  return typeof issue === "string" ? issue : JSON.stringify(issue);
}

export function modeRows(row: InquirySessionItem): InquiryModeRow[] {
  return MODE_LABELS.map(([mode, label]) => {
    const state = row.generation.modes[mode];
    return {
      mode,
      label,
      status: state?.status ?? "pending",
      attempts: state?.attempts ?? 0,
      issues: (state?.issues ?? []).map(issueText),
    };
  });
}
