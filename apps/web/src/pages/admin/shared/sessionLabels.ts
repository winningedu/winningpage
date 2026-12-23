// 탐구와 자기평가 세션 관리 화면이 함께 쓰는 표시 변환.

export const SESSION_STATUS_OPTIONS = [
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

const STEP_STATUS_LABELS = {
  pending: "대기",
  running: "진행 중",
  ok: "완료",
  failed: "실패",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function stepStatusLabel(
  status: keyof typeof STEP_STATUS_LABELS,
): string {
  return STEP_STATUS_LABELS[status];
}

export function ledgerLabel(row: {
  ledgerId: string | null;
  ledgerReversedAt: string | null;
}): string {
  if (!row.ledgerId) return "없음";
  return row.ledgerReversedAt ? "복구됨" : "차감";
}

export function canRecover(row: {
  status: string;
  terminal: object | null;
}): boolean {
  return row.status === "archived" && row.terminal !== null;
}
