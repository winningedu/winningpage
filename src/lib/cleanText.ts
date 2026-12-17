/** falsy 값은 빈 문자열로, 그 밖은 문자열로 바꾸고 앞뒤 공백을 걷는다. */
export function cleanText(value: unknown): string {
  return String(value || "").trim();
}
