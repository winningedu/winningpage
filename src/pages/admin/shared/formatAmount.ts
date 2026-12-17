// 금액 열 칸의 표기. 단위는 열 머리글의 "(원)"이 맡는다(PRD-01#8, REV-01#13).
export function formatAmount(value: number): string {
  return Math.round(value).toLocaleString("ko-KR");
}
