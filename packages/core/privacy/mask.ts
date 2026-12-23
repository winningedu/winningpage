// 개인정보 가림. 서버 응답과 화면이 같이 쓴다.

export type MaskKind = "phone" | "email";

export function maskPhone(value?: string | null) {
  if (!value) return "-";
  const digits = String(value).replace(/[^0-9]/g, "");
  if (digits.length < 7) return "***";
  const head = digits.slice(0, 3);
  const tail = digits.slice(-4);
  return `${head}-****-${tail}`;
}

export function maskEmail(value?: string | null) {
  if (!value) return "-";
  const [local, domain] = String(value).split("@");
  if (!domain || !local) return "***";
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}${"*".repeat(Math.max(1, local.length - head.length))}@${domain}`;
}

const MASKERS = { phone: maskPhone, email: maskEmail };

/** 응답 행에서 지정한 칸만 가린 복사본. 빈 값은 그대로 둔다. */
export function maskRow<Row extends object>(
  row: Row,
  columns: Record<string, MaskKind>,
): Row {
  const masked = { ...row } as Record<string, unknown>;
  for (const [column, kind] of Object.entries(columns)) {
    const value = masked[column];
    if (typeof value === "string" && value)
      masked[column] = MASKERS[kind](value);
  }
  return masked as Row;
}
